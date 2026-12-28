const fs = require("fs");
const path = require("path");
const mysql = require("mysql2/promise");
const dotenv = require("dotenv");
const { Pool } = require("pg");

// Load backend environment variables
dotenv.config({ path: path.join(__dirname, ".env") });

const { getDbSslConfig } = require("./utils/dbSsl");

const connectionString = process.env.DATABASE_URL;
const dbConfig = {
  host: process.env.DB_HOST || process.env.MYSQLHOST,
  user: process.env.DB_USER || process.env.MYSQLUSER,
  password: process.env.DB_PASSWORD || process.env.MYSQLPASSWORD,
  database: process.env.DB_NAME || process.env.MYSQLDATABASE,
  port: Number(process.env.DB_PORT || process.env.MYSQLPORT || 5432),
  ssl: getDbSslConfig()
};

const pgPool = connectionString ? new Pool({
  connectionString,
  ssl: getDbSslConfig(),
  max: 10
}) : new Pool(dbConfig);

function sanitizeParams(params) {
  if (!params || params.length === 0) return params;
  return params.map(p => {
    if (p === null || p === undefined) return null;
    if (typeof p === 'boolean') return p;
    return String(p);
  });
}

function mysqlToPostgres(sql, params) {
  if (params && params.length > 0) {
    let i = 1;
    sql = sql.replace(/\?/g, () => `$${i++}`);
  }
  return sql;
}

const pool = {
  query: async (sql, params) => {
    params = sanitizeParams(params);
    sql = mysqlToPostgres(sql, params);
    const res = await pgPool.query(sql, params);
    const rows = res.rows;
    return [rows, res.fields];
  }
};

const supabaseUrl = process.env.VITE_SUPABASE_URL;
const supabaseKey = process.env.VITE_SUPABASE_ANON_KEY;

async function uploadToSupabaseStorage(filePath, filename, mimeType) {
  const https = require("https");
  if (!supabaseUrl || !supabaseKey) return;

  try {
    const fileContent = fs.readFileSync(filePath);
    const encodedFilename = filename.split('/').map(segment => encodeURIComponent(segment)).join('/');
    const urlObj = new URL(`${supabaseUrl}/storage/v1/object/mc-attachments/${encodedFilename}`);
    
    const options = {
      hostname: urlObj.hostname,
      port: 443,
      path: urlObj.pathname,
      method: "POST",
      headers: {
        "apikey": supabaseKey,
        "Authorization": `Bearer ${supabaseKey}`,
        "Content-Type": mimeType,
        "Content-Length": fileContent.length,
        "x-upsert": "true",
      }
    };

    await new Promise((resolve, reject) => {
      const req = https.request(options, (res) => {
        let body = "";
        res.on("data", (chunk) => body += chunk);
        res.on("end", () => {
          if (res.statusCode === 200 || res.statusCode === 201) {
            console.log(`☁️ Uploaded ${filename} to Supabase!`);
            resolve(true);
          } else {
            console.error(`❌ Upload failed: status ${res.statusCode}`, body);
            resolve(false);
          }
        });
      });
      req.on("error", reject);
      req.write(fileContent);
      req.end();
    });
  } catch (err) {
    console.error("❌ Supabase upload failed:", err);
  }
}

function formatApproverRole(role, department, branch) {
  if (!role) return "Approver";
  const normalized = role.toLowerCase().trim();
  if (normalized === "head_of_department") {
    return `Head Of Department (${department || "N/A"})`;
  }
  if (normalized === "branch_leader") {
    return `Branch Leader (${branch || "N/A"})`;
  }
  if (normalized === "operation_manager" || normalized === "finance_manager") {
    return "Operation Manager";
  }
  if (normalized === "managing_director") {
    return "Managing Director";
  }
  return role.split('_').map(word => word.charAt(0).toUpperCase() + word.slice(1)).join(' ');
}

async function generatePDF(leave) {
  const PDFDocument = require("pdfkit");
  const employeeName = leave.full_name || leave.user_id;
  const employeeBranch = leave.branch || "HQ";
  const appliedAt = leave.created_at || new Date().toISOString();
  
  const submitDate = appliedAt instanceof Date 
     ? appliedAt.toISOString().slice(0, 10) 
     : String(appliedAt).slice(0, 10);
     
  const leaveTypeName = leave.leave_type.toLowerCase().replace(/[^a-z0-9]/g, "-").replace(/-+/g, "-");
  const safeName = employeeName.toUpperCase().replace(/[^A-Z0-9]/g, "_");
  const filename = `${safeName}-${submitDate}-${leaveTypeName}-form.pdf`;

  const folderName = `${employeeName} (${employeeBranch})`.replace(/[\\/:*?"<>|]/g, "_").trim();
  const userUploadsDir = path.join(__dirname, "uploads", folderName);

  if (!fs.existsSync(userUploadsDir)) {
    fs.mkdirSync(userUploadsDir, { recursive: true });
  }

  const filePath = path.join(userUploadsDir, filename);

  await new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: "A4", margin: 51 });
    const writeStream = fs.createWriteStream(filePath);
    doc.pipe(writeStream);

    const pageLeft = 51;
    const pageRight = 544.28;
    const contentWidth = pageRight - pageLeft;

    const formatShortDate = (d) => {
      if (!d) return "-";
      const dt = d instanceof Date ? d : new Date(d);
      if (Number.isNaN(dt.getTime())) return String(d).slice(0, 10);
      return dt.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
    };

    const formatDaysVal = (val) => {
      const num = Number(val);
      return Number.isFinite(num) ? `${num.toFixed(1)} Days` : "-";
    };

    // Header
    doc.fontSize(24).font("Helvetica-Bold").fillColor("#000000")
      .text("RAYHAR GROUP", pageLeft, 51, { width: contentWidth, align: "center", characterSpacing: 0.7 });
    doc.fontSize(16).font("Helvetica-Bold").fillColor("#000000")
      .text("PERMOHONAN CUTI KAKITANGAN", pageLeft, 83, { width: contentWidth, align: "center", characterSpacing: 0.3 });

    // Header Divider
    doc.moveTo(pageLeft, 114).lineTo(pageRight, 114).strokeColor("#000000").lineWidth(2).stroke();

    const leftX = pageLeft;
    const leftColonX = leftX + 85;
    const leftValX = leftColonX + 11;
    const leftValW = 152;

    const rightX = 312;
    const rightColonX = rightX + 74;
    const rightValX = rightColonX + 11;
    const rightValW = pageRight - rightValX;

    const drawKvRow = (y, lLabel, lVal, rLabel, rVal) => {
      doc.fontSize(10.5).font("Helvetica").fillColor("#111111");
      doc.text(lLabel, leftX, y, { width: 83 });
      doc.text(":", leftColonX, y);
      doc.text(lVal, leftValX, y, { width: leftValW });
      const leftH = doc.heightOfString(lVal, { width: leftValW });

      doc.text(rLabel, rightX, y, { width: 72 });
      doc.text(":", rightColonX, y);
      doc.text(rVal, rightValX, y, { width: rightValW });
      const rightH = doc.heightOfString(rVal, { width: rightValW });

      return y + Math.max(leftH, rightH, 15) + 10;
    };

    // Section 1: Maklumat Kakitangan
    let curY = 138;
    doc.fontSize(12).font("Helvetica-Bold").fillColor("#000000")
      .text("MAKLUMAT KAKITANGAN", leftX, curY, { characterSpacing: 0.25 });
    curY += 26;

    const cleanReasonText = (leave.reason || "-").split("[CUTI_GANTI_DATA:")[0].trim() || "-";
    const displayStatus = leave.status ? String(leave.status).trim() : "Pending";
    const applicantPhone = leave.applicant_phone || leave.phone || "-";
    const formattedBranch = (() => {
      const c = String(employeeBranch || "HQ").toUpperCase().trim();
      const toProperCase = (str) => {
        const trimmed = String(str || "").trim();
        if (!trimmed) return "";
        if (["HQ", "JB", "KL"].includes(trimmed.toUpperCase())) return trimmed.toUpperCase();
        return trimmed
          .split(/\s+/)
          .map((word) => {
            const upper = word.toUpperCase();
            if (["HQ", "KL", "JB"].includes(upper)) return upper;
            if (upper === "SDN" || upper === "SDN.") return "Sdn";
            if (upper === "BHD" || upper === "BHD.") return "Bhd";
            return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
          })
          .join(" ");
      };
      const dbName = String(leave.branch_name || "").trim();
      if (dbName) {
        const cleanName = toProperCase(dbName);
        if (cleanName.toUpperCase().startsWith(`${c} -`) || cleanName.toUpperCase() === c) {
          return cleanName;
        }
        return `${c} - ${cleanName}`;
      }
      const map = {
        HQ: "Rayhar HQ", AOR: "Alor Setar", BTP: "Batu Pahat", BTM: "Bertam", CNH: "Cheneh",
        DGN: "Dungun", IPH: "Ipoh", JHB: "Johor Bahru", JB: "Johor Bahru",
        KBG: "Kubang Kerian", KBR: "Kota Bharu", KKS: "Kuala Kangsar", KMM: "Kemaman",
        KTG: "Kuala Terengganu", TGG: "Kuala Terengganu", MJG: "Manjung", MLK: "Melaka",
        MZM: "Muadzam Shah", RMP: "Rompin", SNS: "Seremban", SPJ: "Sungai Petani",
        TWU: "Tawau", JTH: "Jertih", RAYRENT: "Rayhar Rent"
      };
      return map[c] ? `${c} - ${map[c]}` : c;
    })();

    curY = drawKvRow(curY, "Nama Penuh", employeeName || "-", "Cawangan", formattedBranch);
    curY = drawKvRow(curY, "No. Telefon", applicantPhone, "Jenis Cuti", leave.leave_type || "-");
    curY = drawKvRow(curY, "Sebab / Tujuan", cleanReasonText, "Status", displayStatus);

    // Leave Duration Strip (Plain White Background)
    curY += 24;
    const colW = contentWidth / 4;
    const durationLabels = ["Dari", "Hingga", "Bilangan Hari", "Baki Layak"];
    const balanceText =
      leave.balance !== undefined && leave.balance !== null && leave.balance !== ""
        ? formatDaysVal(leave.balance)
        : "-";
    const durationValues = [
      formatShortDate(leave.start_date),
      formatShortDate(leave.end_date),
      formatDaysVal(leave.days),
      balanceText
    ];

    durationLabels.forEach((lbl, idx) => {
      doc.fontSize(10.5).font("Helvetica").fillColor("#111111")
        .text(lbl, pageLeft + idx * colW, curY, { width: colW, align: "center" });
    });
    curY += 20;
    durationValues.forEach((val, idx) => {
      doc.fontSize(11).font("Helvetica").fillColor("#111111")
        .text(val, pageLeft + idx * colW, curY, { width: colW, align: "center" });
    });

    // Section 2: Maklumat Waris (Kecemasan)
    curY += 40;
    doc.fontSize(12).font("Helvetica-Bold").fillColor("#000000")
      .text("MAKLUMAT WARIS (KECEMASAN)", leftX, curY, { characterSpacing: 0.25 });
    curY += 26;

    curY = drawKvRow(curY, "Nama", leave.waris_nama || "-", "Hubungan", leave.waris_hubungan || "-");
    curY = drawKvRow(curY, "No. Telefon", leave.waris_phone || "-", "Alamat", leave.waris_alamat || "-");

    // Section 3: Kelulusan
    curY += 32;
    doc.fontSize(12).font("Helvetica-Bold").fillColor("#000000")
      .text("KELULUSAN", leftX, curY, { characterSpacing: 0.25 });
    curY += 22;

    const sigCols = [
      { x: pageLeft, w: 155, action: "Diluluskan / Tidak Diluluskan", role: "Pengarah Urusan / Pengarah" },
      { x: pageLeft + 169, w: 174, action: "Dicadangkan / Diluluskan Oleh :", role: "Pengurus Haji & Umrah / Kewangan" },
      { x: pageLeft + 357, w: 136, action: "Dicadangkan Oleh :", role: "Pegawai Cawangan" }
    ];

    sigCols.forEach((c) => {
      doc.fontSize(10).font("Helvetica").fillColor("#111111")
        .text(c.action, c.x, curY, { width: c.w });
    });

    const sigLineY = curY + 96;
    sigCols.forEach((c) => {
      doc.moveTo(c.x, sigLineY).lineTo(c.x + c.w, sigLineY)
        .strokeColor("#000000").lineWidth(1.2).stroke();
      doc.fontSize(10).font("Helvetica").fillColor("#111111")
        .text(c.role, c.x, sigLineY + 7, { width: c.w });
      doc.fontSize(9).font("Helvetica").fillColor("#444444")
        .text("Tarikh:", c.x, sigLineY + 41, { width: c.w });
    });

    // Footer Disclaimer
    const footerLineY = 770;
    doc.moveTo(pageLeft, footerLineY).lineTo(pageRight, footerLineY)
      .strokeColor("#d1d5db").lineWidth(1).stroke();
    doc.fontSize(8.5).font("Helvetica-Oblique").fillColor("#222222")
      .text(
        "Borang ini sah digunakan sebagai bukti rasmi cuti kakitangan setelah mendapat kelulusan pihak pengurusan.",
        pageLeft,
        footerLineY + 11,
        { width: contentWidth, align: "center" }
      );

    doc.end();
    writeStream.on("finish", resolve);
    writeStream.on("error", reject);
  });

  console.log(`📄 Generated: ${filename}`);
  const supabaseStoragePath = `${folderName}/${filename}`;
  await uploadToSupabaseStorage(filePath, supabaseStoragePath, "application/pdf");
}

(async () => {
  console.log("⚙️ Starting offline PDF generation script...");
  try {
    const [leaves] = await pool.query(
      `SELECT lr.*, p.full_name, p.branch, p.department,
        (
          SELECT json_agg(
            json_build_object(
              'id', la.id,
              'approver_id', la.approver_id,
              'approver_role', la.approver_role,
              'status', la.status,
              'remarks', la.remarks,
              'created_at', la.created_at,
              'approver_name', p2.full_name,
              'approver_department', p2.department,
              'approver_branch', p2.branch
            ) ORDER BY la.created_at ASC
          )
          FROM leave_approvals la
          LEFT JOIN profiles p2 ON p2.user_id = la.approver_id
          WHERE la.leave_id = lr.leave_id
        ) as approval_history,
        b_comp.branch_name AS branch_name
       FROM leave_requests lr 
       JOIN profiles p ON p.user_id = lr.user_id
       LEFT JOIN LATERAL (
         SELECT b1.company_id, b1.name AS branch_name
         FROM branches b1
         WHERE UPPER(TRIM(b1.code)) = UPPER(TRIM(p.branch))
         ORDER BY CASE
           WHEN EXISTS (
             SELECT 1 FROM company_user_roles cur_b
             WHERE cur_b.user_id = p.user_id AND cur_b.status = 'active' AND cur_b.company_id = b1.company_id
           ) THEN 0
           WHEN b1.company_id = 1 THEN 1
           ELSE 2
         END, b1.company_id DESC, b1.id ASC
         LIMIT 1
       ) b_comp ON TRUE`
    );

    console.log(`Total leave requests in database: ${leaves.length}`);

    for (const leave of leaves) {
      await generatePDF(leave);
    }

    console.log("🎉 PDF generation completed successfully!");
    process.exit(0);
  } catch (err) {
    console.error("❌ Script failed:", err);
    process.exit(1);
  }
})();
