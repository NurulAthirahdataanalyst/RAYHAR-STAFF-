import { API_BASE_URL, getActiveCompanyId } from "@/config/api";

type PresenceMessageListener = (data: any, rawEvent: MessageEvent) => void;

class SharedPresenceStream {
  private source: EventSource | null = null;
  private listeners = new Set<PresenceMessageListener>();
  private currentCompanyId: string | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;

  private ensureConnected() {
    if (typeof window === "undefined" || typeof window.EventSource === "undefined") return;
    const companyId = getActiveCompanyId();
    if (this.source && this.currentCompanyId === companyId && this.source.readyState !== EventSource.CLOSED) {
      return;
    }
    this.closeSource();
    this.currentCompanyId = companyId;
    try {
      const url = `${API_BASE_URL}/api/presence/stream?company_id=${encodeURIComponent(companyId)}`;
      const es = new EventSource(url);
      es.onmessage = (event) => {
        let parsed: any = null;
        try {
          parsed = JSON.parse(event.data);
        } catch {
          parsed = event.data;
        }
        this.listeners.forEach((fn) => {
          try {
            fn(parsed, event);
          } catch (err) {
            console.error("Presence stream listener error:", err);
          }
        });
      };
      es.onerror = () => {
        if (es.readyState === EventSource.CLOSED && this.listeners.size > 0) {
          this.closeSource();
          if (!this.reconnectTimer) {
            this.reconnectTimer = setTimeout(() => {
              this.reconnectTimer = null;
              if (this.listeners.size > 0) {
                this.ensureConnected();
              }
            }, 5000);
          }
        }
      };
      this.source = es;
    } catch {
      // Non-critical if SSE cannot be initialized
    }
  }

  private closeSource() {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.source) {
      try {
        this.source.close();
      } catch {}
      this.source = null;
    }
  }

  subscribe(listener: PresenceMessageListener): () => void {
    this.listeners.add(listener);
    this.ensureConnected();

    return () => {
      this.listeners.delete(listener);
      if (this.listeners.size === 0) {
        this.closeSource();
      }
    };
  }

  reconnectForCompanySwitch() {
    if (this.listeners.size > 0) {
      this.currentCompanyId = null;
      this.ensureConnected();
    }
  }
}

const sharedPresenceStream = new SharedPresenceStream();

if (typeof window !== "undefined") {
  window.addEventListener("rayhar_company_switched", () => {
    sharedPresenceStream.reconnectForCompanySwitch();
  });
}

export function subscribePresenceStream(listener: PresenceMessageListener): () => void {
  return sharedPresenceStream.subscribe(listener);
}
