// Leaflet's default path style. MapLibre strokes circles outside their radius, so the node
// radius is 1.5px less than Leaflet's 10 for the same outer size.
OSM.MapLibre.DATA_LAYER_STYLE = {
  color: "#3388FF",
  fillOpacity: 0.2,
  lineWidth: 3,
  nodeRadius: 8.5,
  changesetColor: "#FF9500"
};

OSM.MapLibre.buildDataLayerStyle = function () {
  const s = OSM.MapLibre.DATA_LAYER_STYLE;

  return {
    "area-fill": {
      type: "fill",
      filter: ["==", ["get", "featureKind"], "area"],
      paint: {
        "fill-color": s.color,
        "fill-opacity": s.fillOpacity
      }
    },
    "line": {
      type: "line",
      filter: ["match", ["get", "featureKind"], ["line", "area"], true, false],
      layout: { "line-cap": "round", "line-join": "round" },
      paint: {
        "line-color": s.color,
        "line-width": s.lineWidth
      }
    },
    "node": {
      type: "circle",
      filter: ["==", ["get", "featureKind"], "point"],
      paint: {
        "circle-radius": s.nodeRadius,
        "circle-color": s.color,
        "circle-opacity": s.fillOpacity,
        "circle-stroke-color": s.color,
        "circle-stroke-width": s.lineWidth
      }
    }
  };
};
