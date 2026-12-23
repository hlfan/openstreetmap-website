//= require maplibre/controls

// The main map's location button is a control-button link, so that it gets the same tooltip
// and disabled styling as the other map controls.
OSM.MapLibre.LocateControl = class extends OSM.MapLibre.GeolocateControl {
  createButton() {
    const $link = $("<a>")
      .attr({ "class": "control-button", "href": "#", "role": "button" })
      .append($("<i>").addClass("fs-5 bi bi-cursor-fill"));

    this.container = document.createElement("div");
    this.container.className = "maplibregl-ctrl";
    $("<div>").attr("class", "control-locate").append($link).appendTo(this.container);
    this.button = $link[0];
  }

  setDisabled(disabled) {
    $(this.button).toggleClass("disabled", disabled).attr("aria-disabled", String(disabled));
  }

  isDisabled() {
    return this.button.classList.contains("disabled");
  }

  setLabel(label) {
    this.button.setAttribute("aria-label", label);
    OSM.MapLibre.setButtonTitle($(this.button), label);
    // Once the tooltip exists it shows the label, so don't restore the
    // native title tooltip as well.
    if (window.bootstrap?.Tooltip.getInstance(this.button)) this.button.removeAttribute("title");
  }

  getContainer() {
    return this.container;
  }
};

OSM.MapLibre.locate = function (options) {
  return new OSM.MapLibre.LocateControl(options);
};
