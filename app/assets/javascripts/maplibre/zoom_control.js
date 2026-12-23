// The main map's zoom buttons are control-button links, so that they get the same tooltips
// and disabled styling as the other map controls.
OSM.MapLibre.zoom = function () {
  const control = {};
  let map, zoomInButton, zoomOutButton;

  function createButton(titleKey, icon, $container, direction) {
    const title = OSM.i18n.t(titleKey);
    return $("<a>")
      .attr({ "class": "control-button " + icon, "href": "#", title, "aria-label": title })
      .append($("<i>").addClass("fs-5 bi bi-" + icon))
      .on("click", function (e) {
        e.preventDefault();
        e.stopPropagation();
        if ($(this).hasClass("disabled")) return;
        // Shift zooms three levels, as with Leaflet
        map.zoomTo(map.getZoom() + (direction * (e.shiftKey ? 3 : 1)), {}, { originalEvent: e.originalEvent });
      })
      .appendTo($container);
  }

  function update() {
    // getZoom() is OSM's zoom; getMinZoom() and getMaxZoom() are MapLibre's
    const zoom = map.getZoom() - OSM.ZOOM_OFFSET;
    for (const [button, disabled] of [[zoomInButton, zoom >= map.getMaxZoom()], [zoomOutButton, zoom <= map.getMinZoom()]]) {
      button.toggleClass("disabled", disabled).attr("aria-disabled", String(disabled));
    }
  }

  control.onAdd = function (_map) {
    map = _map;

    const $container = $("<div>").attr("class", "zoom");
    zoomInButton = createButton("javascripts.map.NavigationControl.ZoomIn", "plus-lg", $container, 1);
    zoomOutButton = createButton("javascripts.map.NavigationControl.ZoomOut", "dash-lg", $container, -1);

    // A base layer switch can change the maximum zoom without zooming
    map.on("zoomend", update);
    map.on("baselayerchange", update);
    update();

    const wrapper = document.createElement("div");
    wrapper.className = "maplibregl-ctrl";
    wrapper.appendChild($container[0]);
    control._container = wrapper;
    return wrapper;
  };

  control.onRemove = function () {
    map.off("zoomend", update);
    map.off("baselayerchange", update);
    control._container.remove();
    map = null;
  };

  control.getContainer = function () {
    return control._container;
  };

  return control;
};
