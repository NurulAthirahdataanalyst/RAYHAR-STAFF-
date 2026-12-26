import React from 'react';
import { LayersControl, TileLayer, LayerGroup } from 'react-leaflet';

const { BaseLayer } = LayersControl;

export const MapBaseLayers: React.FC = React.memo(() => {
  return (
    <LayersControl position="topright">
      <BaseLayer checked name="Street Map">
        <TileLayer
          url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
          maxNativeZoom={19}
          maxZoom={20}
        />
      </BaseLayer>

      <BaseLayer name="Satellite">
        <LayerGroup>
          <TileLayer
            url="https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"
            attribution="Tiles &copy; Esri &mdash; Source: Esri, Maxar, Earthstar Geographics, and the GIS User Community"
            maxNativeZoom={17}
            maxZoom={20}
          />
          <TileLayer
            url="https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}"
            maxNativeZoom={17}
            maxZoom={20}
            opacity={0.9}
          />
          <TileLayer
            url="https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}"
            maxNativeZoom={16}
            maxZoom={20}
            opacity={0.9}
          />
        </LayerGroup>
      </BaseLayer>
    </LayersControl>
  );
});

MapBaseLayers.displayName = 'MapBaseLayers';
