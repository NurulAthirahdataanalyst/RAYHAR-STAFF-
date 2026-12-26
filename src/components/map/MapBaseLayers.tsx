import React from 'react';
import { LayersControl, TileLayer, LayerGroup } from 'react-leaflet';

const { BaseLayer } = LayersControl;

export const MapBaseLayers: React.FC = React.memo(() => {
  return (
    <LayersControl position="topright">
      <BaseLayer checked name="Street Map">
        <TileLayer
          url="https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}"
          attribution="Tiles &copy; Esri &mdash; Source: Esri, DeLorme, NAVTEQ, USGS, Intermap, iPC, NRCAN, Esri Japan, METI, Esri China (Hong Kong), Esri (Thailand), TomTom, 2012"
          maxNativeZoom={17}
          maxZoom={19}
        />
      </BaseLayer>

      <BaseLayer name="Satellite">
        <LayerGroup>
          <TileLayer
            url="https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"
            attribution="Tiles &copy; Esri &mdash; Source: Esri, Maxar, Earthstar Geographics, and the GIS User Community"
            maxNativeZoom={17}
            maxZoom={19}
          />
          <TileLayer
            url="https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}"
            maxNativeZoom={16}
            maxZoom={19}
            opacity={0.85}
          />
        </LayerGroup>
      </BaseLayer>
    </LayersControl>
  );
});

MapBaseLayers.displayName = 'MapBaseLayers';
