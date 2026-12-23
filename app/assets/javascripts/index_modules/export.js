//= require download_util

import * as maplibregl from "maplibre-gl";

export default function (map) {
  const locationFilter = new OSM.MapLibre.LocationFilter();
  locationFilter.on("change", e => update(e.bounds));

  function getBounds() {
    return new maplibregl.LngLatBounds(
      [parseFloat($("#minlon").val()), parseFloat($("#minlat").val())],
      [parseFloat($("#maxlon").val()), parseFloat($("#maxlat").val())]
    );
  }

  function boundsChanged() {
    const bounds = getBounds();
    map.fitBounds(bounds);
    locationFilter.setBounds(bounds);
    locationFilter.enable();
    validateControls();
  }

  function enableFilter(e) {
    e.preventDefault();

    $("#drag_box").hide();

    locationFilter.setBounds(OSM.MapLibre.padBounds(map.getBounds(), -0.2));
    locationFilter.enable();
    update(locationFilter.getBounds());
  }

  function mapMoved() {
    if (!locationFilter.isEnabled()) update(map.getBounds());
  }

  function update(bounds) {
    setBounds(bounds);
    validateControls();
  }

  async function showConfirmationModal() {
    const $modal = $("#export_confirmation");
    const $downloadButton = $modal.find("[data-action=\"download\"]");
    $modal.appendTo("body").modal("show");

    return new Promise(resolve => {
      const onOkClick = () => {
        resolve(true);
        $modal.modal("hide");
      };

      const onModalHidden = () => {
        $downloadButton.off("click", onOkClick);
        $modal.off("hidden.bs.modal", onModalHidden);
        resolve(false);
      };

      $downloadButton.on("click", onOkClick);
      $modal.on("hidden.bs.modal", onModalHidden);
    });
  }

  function setBounds(bounds) {
    const zoom = map.getZoom();
    const sw = OSM.cropLocation(bounds.getSouthWest(), zoom);
    $("#minlon").val(sw.lng);
    $("#minlat").val(sw.lat);
    const ne = OSM.cropLocation(bounds.getNorthEast(), zoom);
    $("#maxlon").val(ne.lng);
    $("#maxlat").val(ne.lat);

    $("#export_overpass").prop("search", `?bbox=${sw.lng},${sw.lat},${ne.lng},${ne.lat}`);
  }

  function validateControls() {
    const tooLarge = OSM.MapLibre.boundsSize(getBounds()) > OSM.MAX_REQUEST_AREA;
    $("#export_osm_too_large").toggle(tooLarge);
    $("#export_commit").toggle(!tooLarge);
  }

  function checkSubmit(e) {
    if (OSM.MapLibre.boundsSize(getBounds()) > OSM.MAX_REQUEST_AREA) e.preventDefault();
  }

  return {
    load(path) {
      OSM.loadSidebarContent(path)
        .then(this.init);
    },

    init() {
      locationFilter.addTo(map);
      map.on("moveend", mapMoved);

      $("#maxlat, #minlon, #maxlon, #minlat").change(boundsChanged);
      $("#drag_box").click(enableFilter);
      $(".export_form").on("submit", checkSubmit);

      document.querySelector(".export_form")
        .addEventListener("turbo:submit-end", OSM.getTurboBlobHandler("map.osm"));

      document.querySelector(".export_form")
        .addEventListener("turbo:before-fetch-response", OSM.turboHtmlResponseHandler);

      document.querySelector(".export_form")
        .addEventListener("turbo:before-fetch-request", function (event) {
          event.detail.fetchOptions.headers.Accept = "application/xml";
        });

      $("#export_overpass").on("click", async function (event) {
        event.preventDefault();
        const downloadUrl = $(this).attr("href");
        const confirmed = await showConfirmationModal();
        if (confirmed) {
          window.location.href = downloadUrl;
        }
      });

      update(map.getBounds());
      return map.getState();
    },

    unload() {
      locationFilter.remove();
      map.off("moveend", mapMoved);
    }
  };
}
