# frozen_string_literal: true

require "application_system_test_case"

class DirectionsSystemTest < ApplicationSystemTestCase
  test "routing icons overlay inputs and can be dragged onto the map" do
    visit directions_path(:anchor => "map=15/1/1")
    assert_selector "#directions_route", :visible => :all
    stub_disable_reverse_geocoding
    icon = find("#sidebar .routing_marker_column span[data-type='from']")
    assert page.evaluate_script(<<~JS, icon)
      (icon => {
        const input = icon.closest(".d-grid").querySelector("input");
        const a = icon.getBoundingClientRect();
        const b = input.getBoundingClientRect();
        const target = document.elementFromPoint(a.left + a.width / 2, a.top + a.height / 2);
        return a.left >= b.left && a.right <= b.right && a.top < b.bottom && a.bottom > b.top &&
          (target === icon || icon.contains(target));
      })(arguments[0])
    JS
    icon.drag_to(find_by_id("map"))
    assert_selector "#sidebar input[name='route_from'][data-lat][data-lon]"
    assert_match(/,/, find("#sidebar input[name='route_from']").value)
    assert_selector "#map .maplibre-gl-marker use[href='#pin-start']", :visible => :all
  end

  test "updates route output on mode change" do
    visit directions_path

    fill_in "route_from", :with => "60 30"
    stub_straight_routing(:start_instruction => "Start popup text")
    fill_in("route_to", :with => "61 31").send_keys :enter

    within "#sidebar" do
      assert_content "Start popup text (car)"
    end
    # Opacity for the layer as a whole, so the route isn't darker where it doubles back
    assert_equal [1, 0.3], page.evaluate_script(<<~JS)
      ["line-opacity", "line-layer-opacity"].map(property => window.__map__.getPaintProperty("directions-route", property))
    JS

    choose :option => "bicycle", :allow_label_click => true

    within "#sidebar" do
      assert_content "Start popup text (bicycle)"
    end
  end

  test "changing modes cancels the previous route and keeps the new one loading" do
    visit directions_path

    stub_disable_reverse_geocoding
    stub_routing <<~JS
      return new Promise((resolve, reject) => {
        signal.addEventListener("abort", () => reject(signal.reason));
        if (this.mode === "bicycle") window.failBicycleRoute = () => reject(new Error());
      });
    JS

    fill_in "route_from", :with => "60 30"
    fill_in("route_to", :with => "61 31").send_keys :tab
    assert_selector "#directions_loader"

    choose :option => "bicycle", :allow_label_click => true
    choose :option => "foot", :allow_label_click => true
    execute_script "window.failBicycleRoute()"

    assert_selector "#directions_loader"
    assert_no_selector "#directions_error"
  end

  test "swaps route endpoints on reverse button click" do
    visit directions_path

    fill_in "route_from", :with => "60 30"
    stub_straight_routing(:start_instruction => "Start popup text")
    stub_disable_reverse_geocoding
    fill_in("route_to", :with => "61 31").send_keys :enter

    click_on :class => "reverse_directions"

    start_location = find_by_id("route_from").value
    finish_location = find_by_id("route_to").value

    click_on :class => "reverse_directions"

    assert_equal finish_location, find_by_id("route_from").value
    assert_equal start_location, find_by_id("route_to").value
  end

  test "removes popup on sidebar close" do
    visit directions_path

    fill_in "route_from", :with => "60 30"
    stub_straight_routing(:start_instruction => "Start popup text")
    fill_in("route_to", :with => "61 31").send_keys :enter

    within "#map" do
      assert_no_content "Start popup text"
    end

    within_sidebar do
      direction_entry = find "td", :text => "Start popup text"
      direction_entry.click
    end

    within "#map" do
      assert_content "Start popup text"
    end

    find("#sidebar .sidebar-close-controls button[aria-label='Close']").click

    within "#map" do
      assert_no_content "Start popup text"
    end
  end

  test "shows the route again on enter after sidebar close" do
    visit directions_path

    fill_in "route_from", :with => "60 30"
    stub_straight_routing(:start_instruction => "Start popup text")
    fill_in("route_to", :with => "61 31").send_keys :enter

    within_sidebar do
      assert_content "Start popup text"
    end

    find("#sidebar .sidebar-close-controls button[aria-label='Close']").click

    assert_no_selector "#sidebar_content", :text => "Start popup text"

    find_by_id("route_to").send_keys :enter

    within_sidebar do
      assert_content "Start popup text"
    end
  end

  private

  def stub_straight_routing(start_instruction: "Start here", finish_instruction: "Finish there")
    expose_maplibregl
    stub_routing <<~CALLBACK
      const distance = maplibregl.LngLat.convert(points[0]).distanceTo(maplibregl.LngLat.convert(points[1]));
      const time = distance * 30;
      return Promise.resolve({
        line: points,
        steps: [
          ["start", `<b>1.</b> #{start_instruction} (${this.mode})`, distance, points],
          ["destination", `<b>2.</b> #{finish_instruction} (${this.mode})`, 0, [points[1]]]
        ],
        distance,
        time
      });
    CALLBACK
  end

  def stub_routing(callback_code)
    # The directions module is imported after the page has loaded, so wait
    # for its engines before replacing their routing.
    execute_script <<~SCRIPT
      (function stub() {
        if (!OSM.directionsEngines) return setTimeout(stub, 10);
        for (const engine of OSM.directionsEngines) {
          engine.getRoute = function(points, signal) {
              #{callback_code}
          };
        }
        document.documentElement.dataset.routingStubbed = "true";
      })();
    SCRIPT
    assert_selector "html[data-routing-stubbed]", :visible => :all
  end

  def stub_disable_reverse_geocoding
    execute_script <<~SCRIPT
      $(() => {
        const originalFetch = window.fetch;
        window.fetch = function(input, init) {
          if (!input?.url?.startsWith(OSM.NOMINATIM_URL)) return originalFetch.apply(this, arguments);
          return Promise.resolve(new Response(JSON.stringify({}), {
            status: 200,
            headers: { "Content-Type": "application/json" }
          }));
        };
      });
    SCRIPT
  end
end
