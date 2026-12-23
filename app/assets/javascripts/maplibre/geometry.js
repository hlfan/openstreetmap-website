OSM.MapLibre.addGeoJSONLayer = function (map, id, geojson, style = {}) {
  OSM.MapLibre.removeGeoJSONLayer(map, id);

  map.addSource(id, { type: "geojson", data: geojson });

  // One layer per geometry kind, as a collection may mix them. Single-kind point and line
  // layers keep the bare id, which callers such as new_note.js use.
  const kinds = OSM.MapLibre._collectGeometryKinds(geojson);
  const single = kinds.size === 1;
  const color = style.color || "#FF6200";
  const linePaint = {
    "line-color": color,
    "line-width": style.weight || 4,
    "line-opacity": style.opacity ?? 1
  };
  // Unlike line-opacity, line-layer-opacity doesn't darken where a line overlaps itself,
  // like Leaflet's single SVG path.
  if ("layerOpacity" in style) linePaint["line-layer-opacity"] = style.layerOpacity;

  if (kinds.has("point")) {
    map.addLayer({
      id: single ? id : id + "-circle",
      type: "circle",
      source: id,
      paint: {
        "circle-radius": style.radius || 6,
        "circle-color": color,
        "circle-opacity": style.fillOpacity ?? style.opacity ?? 1,
        "circle-stroke-width": style.weight || 2,
        "circle-stroke-color": color,
        "circle-stroke-opacity": style.opacity ?? 1
      }
    });
  }
  if (kinds.has("line")) {
    map.addLayer({
      id: single ? id : id + "-line",
      type: "line",
      source: id,
      paint: linePaint,
      layout: { "line-cap": "round", "line-join": "round" }
    });
  }
  if (kinds.has("polygon")) {
    map.addLayer({
      id: id + "-fill",
      type: "fill",
      source: id,
      paint: {
        "fill-color": color,
        "fill-opacity": style.fillOpacity ?? 0.5
      }
    });
    // The line layer above, if any, already outlines the polygons.
    if (!map.getLayer(id + "-line")) {
      map.addLayer({
        id: id + "-line",
        type: "line",
        source: id,
        paint: linePaint,
        layout: { "line-cap": "round", "line-join": "round" }
      });
    }
  }
};

OSM.MapLibre.removeGeoJSONLayer = function (map, id) {
  // Every layer id that addGeoJSONLayer can add.
  for (const suffix of ["", "-fill", "-line", "-circle"]) {
    if (map.getLayer(id + suffix)) map.removeLayer(id + suffix);
  }
  if (map.getSource(id)) map.removeSource(id);
};

OSM.MapLibre.updateGeoJSONSource = function (map, id, geojson) {
  const source = map.getSource(id);
  if (source) source.setData(geojson);
};

OSM.MapLibre._collectGeometryKinds = function (geojson) {
  const kinds = new Set();
  const addType = type => {
    if (type === "Point" || type === "MultiPoint") kinds.add("point");
    else if (type === "LineString" || type === "MultiLineString") kinds.add("line");
    else if (type === "Polygon" || type === "MultiPolygon") kinds.add("polygon");
    return kinds.size === 3;
  };
  if (geojson.type === "FeatureCollection") {
    for (const f of geojson.features || []) {
      if (addType(f?.geometry?.type)) break;
    }
  } else if (geojson.type === "Feature") {
    addType(geojson.geometry?.type);
  } else {
    addType(geojson.type);
  }
  return kinds;
};

OSM.MapLibre.lineGeoJSON = function (coords) {
  return {
    type: "Feature",
    geometry: {
      type: "LineString",
      coordinates: coords.map(c => [c.lng, c.lat])
    }
  };
};

OSM.MapLibre.circleGeoJSON = function (center, radiusMeters) {
  const numSteps = 64;
  const coords = [];
  const earthRadius = 6371008.8;
  const lat = center.lat * Math.PI / 180;
  const lng = center.lng * Math.PI / 180;
  const d = radiusMeters / earthRadius;

  for (let i = 0; i <= numSteps; i++) {
    const bearing = (2 * Math.PI * i) / numSteps;
    const pLat = Math.asin((Math.sin(lat) * Math.cos(d)) + (Math.cos(lat) * Math.sin(d) * Math.cos(bearing)));
    const pLng = lng + Math.atan2(Math.sin(bearing) * Math.sin(d) * Math.cos(lat),
                                  Math.cos(d) - (Math.sin(lat) * Math.sin(pLat)));
    coords.push([(pLng * 180) / Math.PI, (pLat * 180) / Math.PI]);
  }

  return {
    type: "Feature",
    geometry: { type: "Polygon", coordinates: [coords] }
  };
};

OSM.MapLibre.rectangleGeoJSON = function (bounds, properties) {
  const sw = bounds.getSouthWest();
  const ne = bounds.getNorthEast();
  const feature = {
    type: "Feature",
    geometry: {
      type: "Polygon",
      coordinates: [[
        [sw.lng, sw.lat],
        [ne.lng, sw.lat],
        [ne.lng, ne.lat],
        [sw.lng, ne.lat],
        [sw.lng, sw.lat]
      ]]
    }
  };
  if (properties) feature.properties = properties;
  return feature;
};

OSM.MapLibre.getGeoJSONBounds = function (geojson) {
  const bounds = new maplibregl.LngLatBounds();

  function processCoords(coords) {
    if (typeof coords[0] === "number") {
      bounds.extend(coords);
    } else {
      coords.forEach(processCoords);
    }
  }

  if (geojson.type === "FeatureCollection") {
    geojson.features.forEach(f => processCoords(f.geometry.coordinates));
  } else if (geojson.type === "Feature") {
    processCoords(geojson.geometry.coordinates);
  } else if (geojson.coordinates) {
    processCoords(geojson.coordinates);
  }

  return bounds;
};

// Measured eastwards, so bounds across the antimeridian (ne.lng < sw.lng) aren't negative.
OSM.MapLibre._boundsLngSpan = function (bounds) {
  const lngSpan = bounds.getNorthEast().lng - bounds.getSouthWest().lng;
  return lngSpan < 0 ? lngSpan + 360 : lngSpan;
};

OSM.MapLibre.boundsSize = function (bounds) {
  const sw = bounds.getSouthWest();
  const ne = bounds.getNorthEast();
  return (ne.lat - sw.lat) * OSM.MapLibre._boundsLngSpan(bounds);
};

// MapLibre's LngLatBounds.contains only accepts points.
OSM.MapLibre.boundsContainBounds = function (outer, inner) {
  return outer.contains(inner.getSouthWest()) && outer.contains(inner.getNorthEast());
};

OSM.MapLibre.boundsToBBoxString = function (bounds) {
  const sw = bounds.getSouthWest();
  const ne = bounds.getNorthEast();
  return [sw.lng, sw.lat, ne.lng, ne.lat].join(",");
};

OSM.MapLibre.padBounds = function (bounds, bufferRatio) {
  const sw = bounds.getSouthWest();
  const ne = bounds.getNorthEast();
  const latPad = (ne.lat - sw.lat) * bufferRatio;
  const lngPad = OSM.MapLibre._boundsLngSpan(bounds) * bufferRatio;
  return new maplibregl.LngLatBounds(
    [sw.lng - lngPad, sw.lat - latPad],
    [ne.lng + lngPad, ne.lat + latPad]
  );
};

