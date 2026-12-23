//= require jquery
//= require js-cookie/dist/js.cookie
//= require osm
//= require maplibre/map
//= require maplibre/geometry
//= require maplibre/location_filter
//= require maplibre/main_map

describe("MapLibre main map object highlight", function () {
  let map, added, addGeoJSONLayer;
  const geojson = { type: "Feature", geometry: { type: "Point", coordinates: [-0.128, 51.508] } };

  beforeEach(function () {
    map = Object.create(OSM.MapLibre.MainMap.prototype);
    map._overlayRestorers = new Map();
    map._objectSourceIds = [];
    map._objectSourceBounds = new Map();
    map._objectLayerIds = new Map();
    map.getStyle = () => ({ layers: [] });
    added = [];
    addGeoJSONLayer = OSM.MapLibre.addGeoJSONLayer;
    OSM.MapLibre.addGeoJSONLayer = (_map, id) => added.push(id);
  });

  afterEach(function () {
    OSM.MapLibre.addGeoJSONLayer = addGeoJSONLayer;
  });

  it("draws the highlight while tiles are still loading", function () {
    map.style = { _loaded: true };
    map.isStyleLoaded = () => false;

    map._addObjectSource("osm-data-highlight", geojson, {});

    expect(added).to.deep.eq(["osm-data-highlight"]);
  });

  it("leaves the highlight to style.load before the style has loaded", function () {
    map.style = { _loaded: false };
    map.isStyleLoaded = () => false;

    map._addObjectSource("osm-data-highlight", geojson, {});

    expect(added).to.deep.eq([]);
    map._overlayRestorers.get("object-osm-data-highlight")();
    expect(added).to.deep.eq(["osm-data-highlight"]);
  });
});
