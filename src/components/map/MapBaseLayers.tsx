import React from 'react';
import { LayersControl, TileLayer, LayerGroup } from 'react-leaflet';

const { BaseLayer } = LayersControl;

export const MapBaseLayers: React.FC = React.memo(() => {
  return (
    <LayersControl position="topright">
      <BaseLayer checked name="Street Map">
        <TileLayer
          url="https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png"
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors &copy; <a href="https://carto.com/attributions">CARTO</a>'
          subdomains={['a', 'b', 'c', 'd']}
          maxZoom={20}
        />
      </BaseLayer>

      <BaseLayer name="Satellite">
        <LayerGroup>
          <TileLayer
            url="https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"
            attribution="Tiles &copy; Esri &mdash; Source: Esri, Maxar, Earthstar Geographics, and the GIS User Community"
            maxZoom={19}
          />
          <TileLayer
            url="https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}"
            maxZoom={19}
            opacity={0.85}
          />
        </LayerGroup>
      </BaseLayer>
    </LayersControl>
  );
});

MapBaseLayers.displayName = 'MapBaseLayers';
