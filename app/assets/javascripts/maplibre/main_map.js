//= require maplibre/map
//= require maplibre/geometry
//= require maplibre/data_layer
//= require maplibre/attribution
//= require maplibre/i18n
//= require @maptiler/maplibre-gl-omt-language
//= require download_util

// System tests look for the highlight's layers by the osm-data- prefix.
const HIGHLIGHT_SOURCE_ID = "osm-data-highlight";

OSM.MapLibre.MainMap = class extends OSM.MapLibre.Map {
  constructor({ container, ...options } = {}) {
    const baseLayers = OSM.LAYER_DEFINITIONS.map(
      ({ credit, nameId, style, styleDark, ...layerOptions }) => {
        if (nameId) layerOptions.name = OSM.i18n.t(`javascripts.map.base.${nameId}`);
        layerOptions.style = style;
        layerOptions.styleDark = styleDark;
        layerOptions.credit = credit;
        return layerOptions;
      }
    );

    const defaultLayer = baseLayers[0];
    const initialStyle = (OSM.isDark("map") && defaultLayer.styleDark) || defaultLayer.style;

    super({
      container,
      style: initialStyle,
      allowRotation: false,
      attributionControl: false,
      maxPitch: 0,
      zoomSnap: 1.0,
      ...options
    });

    this.baseLayers = baseLayers;
    this._currentBaseLayer = defaultLayer;
    this._layers = new Set();
    this._object = null;
    this._objectLoader = null;
    this._objectMarkers = [];
    this._objectSourceIds = [];
    this._objectSourceBounds = new Map();
    this._objectLayerIds = new Map();
    this._overlayRestorers = new Map();

    this.noteLayer = Object.assign(new maplibregl.Evented(), {
      options: { code: "N" }
    });

    this.dataLayer = new OSM.MapLibre.DataLayer({ code: "D" });

    this.gpsLayer = Object.assign(new maplibregl.Evented(), {
      options: { code: "G" }
    });

    const attrCredit = this._currentBaseLayer.credit;
    // Unlike the embed: no "Report a problem" link, links open in the same
    // tab, and the attribution never collapses (as with Leaflet).
    this._attributionControl = new OSM.MapLibre.AttributionControl({
      credit: attrCredit,
      compact: false
    });
    this.addControl(this._attributionControl);

    this._applyBaseLayerMaxZoom();

    this.on("style.load", () => {
      for (const [, restorer] of this._overlayRestorers) {
        restorer();
      }
    });
  }

  updateLayers(layerParam) {
    const oldLayer = this._currentBaseLayer;
    let newLayer;

    for (const layer of this.baseLayers) {
      if (!newLayer || layerParam.includes(layer.code)) {
        newLayer = layer;
      }
    }

    if (newLayer && newLayer !== oldLayer) {
      this._switchBaseLayer(newLayer);
    }
  }

  _switchBaseLayer(layer) {
    this._currentBaseLayer = layer;
    const style = (OSM.isDark("map") && layer.styleDark) || layer.style;

    this._attributionControl._credit = layer.credit;

    this.setStyle(style, { diff: false });

    this._applyBaseLayerMaxZoom();

    if (layer.layerId === "openmaptiles_osm") {
      OSM.MapLibre.setOMTMapLanguage(this);
    }

    this.fire("baselayerchange", { layer });
  }

  _applyBaseLayerMaxZoom() {
    if (this._currentBaseLayer.maxZoom) {
      this.setMaxZoom(this._currentBaseLayer.maxZoom - OSM.ZOOM_OFFSET);
    }
  }

  getLayersCode() {
    let code = this._currentBaseLayer.code || "";
    if (this.hasLayer(this.noteLayer)) code += this.noteLayer.options.code;
    if (this.hasLayer(this.dataLayer)) code += this.dataLayer.options.code;
    if (this.hasLayer(this.gpsLayer)) code += this.gpsLayer.options.code;
    return code;
  }

  getMapBaseLayerId() {
    return this._currentBaseLayer?.layerId;
  }

  getMapBaseLayer() {
    return this._currentBaseLayer;
  }

  hasLayer(layer) {
    return this._layers.has(layer);
  }

  addLayer(layer) {
    if (layer && typeof layer === "object" &&
        "id" in layer && "type" in layer && "source" in layer) {
      return super.addLayer(layer);
    }

    if (this._layers.has(layer)) return this;
    this._layers.add(layer);

    if (layer === this.gpsLayer) {
      this._addGpsSource();
      layer.fire("add");
      this.fire("overlayadd", { layer });
    } else if (layer === this.noteLayer) {
      layer.fire("add"); // notes.js listens and fires "overlayadd"
    } else if (layer === this.dataLayer) {
      layer.onAdd(this); // DataLayer manages _map and fires "add"
    } else if (layer instanceof maplibregl.Marker) {
      if (!layer._map) layer.addTo(this);
    } else if (typeof layer.addTo === "function") {
      layer.addTo(this);
    }

    return this;
  }

  removeLayer(layer) {
    if (typeof layer === "string") {
      return super.removeLayer(layer);
    }

    if (!this._layers.has(layer)) return this;
    this._layers.delete(layer);

    if (layer === this.gpsLayer) {
      this._removeGpsSource();
      layer.fire("remove");
      this.fire("overlayremove", { layer });
    } else if (layer === this.noteLayer) {
      layer.fire("remove"); // notes.js listens and fires "overlayremove"
    } else if (layer === this.dataLayer) {
      layer.onRemove();
    } else if (typeof layer.remove === "function") {
      layer.remove();
    }

    return this;
  }

  _addGpsSource() {
    const addGps = () => {
      if (!this.getSource("gps")) {
        this.addSource("gps", {
          type: "raster",
          tiles: ["https://gps.tile.openstreetmap.org/lines/{z}/{x}/{y}.png"],
          tileSize: 256,
          maxzoom: 20
        });
      }
      if (!this.getLayer("gps")) {
        super.addLayer({ id: "gps", type: "raster", source: "gps" });
      }
    };

    this._overlayRestorers.set("gps", addGps);

    if (this.isStyleReady()) {
      addGps();
    }
  }

  _removeGpsSource() {
    this._overlayRestorers.delete("gps");
    if (this.getLayer("gps")) super.removeLayer("gps");
    if (this.getSource("gps")) this.removeSource("gps");
  }

  // Takes an OSM zoom. Jumps by default, so that callers see the new view straight away.
  setView(center, zoom, options = {}) {
    const mapLibreZoom = zoom - OSM.ZOOM_OFFSET;
    if (options.animate === true) {
      this.flyTo({ center, zoom: mapLibreZoom });
    } else {
      this.jumpTo({ center, zoom: mapLibreZoom });
    }
    return this;
  }

  // MapLibre's fitBounds gives an invalid zoom for zero-area bounds, such as a node's.
  // Leaflet's zooms in as far as it can, so do that.
  fitBounds(bounds, options = {}, eventData) {
    const b = maplibregl.LngLatBounds.convert(bounds);
    if (!b.isEmpty() && OSM.MapLibre.boundsSize(b) === 0) {
      const zoom = Math.min(options.maxZoom ?? Infinity, this.getMaxZoom());
      this.jumpTo({ center: b.getCenter(), zoom }, eventData);
      return this;
    }
    return super.fitBounds(b, options, eventData);
  }

  panInside(latlng, options = {}) {
    const padding = options.padding || [0, 0];
    const point = this.project(latlng);
    const container = this.getContainer();
    const width = container.offsetWidth;
    const height = container.offsetHeight;

    if (point.x < padding[0] || point.x > width - padding[0] ||
        point.y < padding[1] || point.y > height - padding[1]) {
      this.panTo(latlng);
    }
    return this;
  }

  getSize() {
    const container = this.getContainer();
    return { x: container.offsetWidth, y: container.offsetHeight };
  }

  addObject(object, callback) {
    class ElementGoneError extends Error {
      constructor(message = "Element is gone") {
        super(message);
        this.name = "ElementGoneError";
      }
    }

    const palette = OSM.MapLibre.DATA_LAYER_STYLE;

    // Leaflet's objectStyle, but MapLibre strokes circles outside their radius, so the
    // radius is Leaflet's 10 less half the stroke.
    const highlightStyle = {
      color: "#FF6200",
      weight: 4,
      opacity: 1,
      fillOpacity: 0.5,
      radius: 8
    };

    const changesetStyle = {
      weight: 4,
      color: palette.changesetColor,
      opacity: 1,
      fillOpacity: 0
    };

    const haloStyle = {
      weight: 2.5,
      radius: 20,
      fillOpacity: 0.5,
      color: "#FF6200"
    };

    this.removeObject();

    if (object.type === "note" || object.type === "changeset") {
      this._objectLoader = { abort: () => {} };
      this._object = object;

      if (object.type === "note") {
        const haloId = "object-halo";
        const haloGeoJSON = {
          type: "Feature",
          geometry: { type: "Point", coordinates: [object.latLng.lng, object.latLng.lat] }
        };
        this._addObjectSource(haloId, haloGeoJSON, haloStyle);

        if (object.icon) {
          const marker = new OSM.MapLibre.Marker({ icon: object.icon.icon, color: object.icon.color })
            .setLngLat(object.latLng)
            .addTo(this);
          this._objectMarkers.push(marker);
        }
      } else if (object.type === "changeset") {
        if (object.bbox) {
          const bounds = new maplibregl.LngLatBounds(
            [object.bbox.minlon, object.bbox.minlat],
            [object.bbox.maxlon, object.bbox.maxlat]
          );
          const rectGeoJSON = OSM.MapLibre.rectangleGeoJSON(bounds);
          this._addObjectSource("object-changeset", rectGeoJSON, changesetStyle);
        }
      }

      const bounds = this._getObjectBounds();
      if (callback) callback(bounds);
      this.fire("overlayadd", { layer: this._object });
    } else {
      const map = this;
      this._objectLoader = new AbortController();
      fetch(OSM.apiUrl(object), {
        headers: { accept: "application/json", ...OSM.oauth },
        signal: this._objectLoader.signal
      })
        .then(async response => {
          if (response.ok) return response.json();
          if (response.status === 410) throw new ElementGoneError();
          const status = `HTTP Error ${response.status} ${response.statusText}`;
          if (response.status !== 400 && response.status !== 429 && response.status !== 509) throw new Error(status);
          const text = await response.text();
          throw new Error(text || status);
        })
        .then(function (data) {
          const visibleData = {
            ...data,
            elements: data.elements?.filter(el => el.visible !== false) ?? []
          };

          const fc = OSM.MapLibre.osmJsonToGeoJSON(visibleData, {
            nodeFilter: (node, ctx) => {
              if (object.type === "node") return node.id === Number(object.id);
              if (object.type === "way") return false;
              if (object.type === "relation") return ctx.relationNodeIds.has(node.id);
              return false;
            }
          });

          map._object = object;
          map._addObjectSource(HIGHLIGHT_SOURCE_ID, fc, highlightStyle);

          if (callback) callback(OSM.MapLibre.getGeoJSONBounds(fc));
          map.fire("overlayadd", { layer: map._object });
          $("#browse_status").empty();
        })
        .catch(function (error) {
          if (error.name === "AbortError") return;
          if (error instanceof ElementGoneError) {
            $("#browse_status").empty();
            return;
          }
          OSM.displayLoadError(error?.message, () => {
            $("#browse_status").empty();
          });
        });
    }
  }

  _addObjectSource(id, geojson, style) {
    if (!this._objectSourceIds.includes(id)) {
      this._objectSourceIds.push(id);
    }
    this._objectSourceBounds.set(id, OSM.MapLibre.getGeoJSONBounds(geojson));
    const restorer = () => {
      OSM.MapLibre.addGeoJSONLayer(this, id, geojson, style);
      const layerIds = this.getStyle().layers
        .filter(l => l.source === id)
        .map(l => l.id);
      this._objectLayerIds.set(id, layerIds);
    };
    this._overlayRestorers.set("object-" + id, restorer);
    if (this.isStyleReady()) restorer();
  }

  _getObjectBounds() {
    const bounds = new maplibregl.LngLatBounds();
    for (const id of this._objectSourceIds) {
      bounds.extend(this._objectSourceBounds.get(id));
    }
    for (const marker of this._objectMarkers) {
      bounds.extend(marker.getLngLat());
    }
    return bounds;
  }

  removeObject() {
    const previousObject = this._object;
    const hadContent = previousObject || this._objectMarkers.length || this._objectSourceIds.length;
    this._object = null;
    if (this._objectLoader) this._objectLoader.abort();
    for (const marker of this._objectMarkers) {
      marker.remove();
    }
    this._objectMarkers = [];
    for (const id of this._objectSourceIds) {
      this._overlayRestorers.delete("object-" + id);
      this._objectSourceBounds.delete(id);
      this._objectLayerIds.delete(id);
      OSM.MapLibre.removeGeoJSONLayer(this, id);
    }
    this._objectSourceIds = [];
    if (hadContent) {
      this.fire("overlayremove", { layer: previousObject });
    }
  }

  bringElementHighlightToFront() {
    for (const layerId of this._objectLayerIds.get(HIGHLIGHT_SOURCE_ID) ?? []) {
      this.moveLayer(layerId);
    }
  }

  getState() {
    return {
      center: this.getCenter().wrap(),
      zoom: Math.round(this.getZoom()),
      layers: this.getLayersCode()
    };
  }

  setState(state, options) {
    if (state.center) this.setView(state.center, state.zoom, options);
    if (state.layers) this.updateLayers(state.layers);
  }

  // As Leaflet's invalidateSize({ pan: false }): MapLibre's resize() keeps the centre, which
  // moves the content when only one edge of the map moves.
  resizeKeepingTopLeft() {
    const topLeft = this.unproject([0, 0]);
    this.resize();
    this.panBy(this.project(topLeft), { animate: false });
    return this;
  }

  setSidebarOverlaid(overlaid) {
    const mediumDeviceWidth = window.getComputedStyle(document.documentElement).getPropertyValue("--bs-breakpoint-md");
    const isMediumDevice = window.matchMedia(`(max-width: ${mediumDeviceWidth})`).matches;
    const sidebarWidth = $("#sidebar").width();
    const sidebarHeight = $("#sidebar").height();
    if (overlaid && !$("#content").hasClass("overlay-sidebar")) {
      $("#content").addClass("overlay-sidebar");
      this.resizeKeepingTopLeft();
      if (isMediumDevice) {
        this.panBy([0, -sidebarHeight], { animate: false });
      } else if ($("html").attr("dir") !== "rtl") {
        this.panBy([-sidebarWidth, 0], { animate: false });
      }
    } else if (!overlaid && $("#content").hasClass("overlay-sidebar")) {
      if (isMediumDevice) {
        this.panBy([0, $("#map").height() / 2], { animate: false });
      } else if ($("html").attr("dir") !== "rtl") {
        this.panBy([sidebarWidth, 0], { animate: false });
      }
      $("#content").removeClass("overlay-sidebar");
      this.resizeKeepingTopLeft();
    }
    return this;
  }

  getUrl(marker) {
    const search = new URLSearchParams();

    if (marker && this.hasLayer(marker)) {
      const ll = marker.getLngLat();
      const { lat, lng } = OSM.cropLocation(ll, Math.round(this.getZoom()));
      search.set("mlat", lat);
      search.set("mlon", lng);
    }

    return {
      pathname: "/",
      search,
      hash: OSM.formatHash(this)
    };
  }

  getShortUrl(marker) {
    const zoom = Math.round(this.getZoom()),
          latLng = marker && this.hasLayer(marker) ? marker.getLngLat().wrap() : this.getCenter().wrap(),
          char_array = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_~",
          x = Math.round((latLng.lng + 180.0) * ((1 << 30) / 90.0)),
          y = Math.round((latLng.lat + 90.0) * ((1 << 30) / 45.0)),
          c1 = interlace(x >>> 17, y >>> 17),
          c2 = interlace((x >>> 2) & 0x7fff, (y >>> 2) & 0x7fff);
    let pathname = "/go/";

    for (let i = 0; i < Math.ceil((zoom + 8) / 3.0) && i < 5; ++i) {
      const digit = (c1 >> (24 - (6 * i))) & 0x3f;
      pathname += char_array.charAt(digit);
    }
    for (let i = 5; i < Math.ceil((zoom + 8) / 3.0); ++i) {
      const digit = (c2 >> (24 - (6 * (i - 5)))) & 0x3f;
      pathname += char_array.charAt(digit);
    }
    for (let i = 0; i < ((zoom + 8) % 3); ++i) pathname += "-";

    function interlace(x, y) {
      let interlaced_x = x,
          interlaced_y = y;
      interlaced_x = (interlaced_x | (interlaced_x << 8)) & 0x00ff00ff;
      interlaced_x = (interlaced_x | (interlaced_x << 4)) & 0x0f0f0f0f;
      interlaced_x = (interlaced_x | (interlaced_x << 2)) & 0x33333333;
      interlaced_x = (interlaced_x | (interlaced_x << 1)) & 0x55555555;
      interlaced_y = (interlaced_y | (interlaced_y << 8)) & 0x00ff00ff;
      interlaced_y = (interlaced_y | (interlaced_y << 4)) & 0x0f0f0f0f;
      interlaced_y = (interlaced_y | (interlaced_y << 2)) & 0x33333333;
      interlaced_y = (interlaced_y | (interlaced_y << 1)) & 0x55555555;
      return (interlaced_x << 1) | interlaced_y;
    }

    const search = new URLSearchParams();
    const layers = this.getLayersCode().replace("M", "");

    if (layers) search.set("layers", layers);
    if (marker && this.hasLayer(marker)) search.set("m", "");
    if (this._object) search.set(this._object.type, this._object.id);

    return { pathname, search };
  }

  getEmbedUrl(marker) {
    const search = new URLSearchParams({
      bbox: OSM.MapLibre.boundsToBBoxString(this.getBounds()),
      layer: this.getMapBaseLayerId()
    });

    if (marker && this.hasLayer(marker)) {
      const latLng = marker.getLngLat().wrap();
      search.set("marker", latLng.lat + "," + latLng.lng);
    }

    return { search };
  }

  getGeoUri(marker) {
    let latLng = this.getCenter();
    const zoom = Math.round(this.getZoom());

    if (marker && this.hasLayer(marker)) {
      latLng = marker.getLngLat();
    }

    const { lat, lng } = OSM.cropLocation(latLng, zoom);
    return `geo:${lat},${lng}?z=${zoom}`;
  }
};

OSM.isDark = function (subject) {
  const data = `${subject}-theme`,
        theme = $(`[data-${data}]`).first().data(data);
  if (theme) return theme === "dark";
  return window.matchMedia("(prefers-color-scheme: dark)").matches;
};

OSM.noteMarkers = {
  "closed": { icon: "tick", color: "var(--marker-green)" },
  "new": { icon: "plus", color: "var(--marker-blue)" },
  "open": { icon: "exclam", color: "var(--marker-red)" }
};
