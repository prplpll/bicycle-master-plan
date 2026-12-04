/*
    The snow layer on the map (config map.snow): reports of bike paths that are not cleared.

    The layer is loaded from /snow/data (a whole season, cached for a minute) instead of the day
    cached /data/layer, and shown through a time window: the last 24 hours, 3 or 7 days, the whole
    season, or one chosen day. The window is kept in the address as &snow=7d or &snow=2026-12-01.
    It plugs into main.js through core.layer_handlers.
*/
var snow = (function() {
    var WINDOWS = ['24h', '3d', '7d', 'season'];
    var WINDOW_LABELS = {'24h': '24 h', '3d': '3 days', '7d': '7 days', 'season': 'Season'};
    var DAY = 24 * 3600 * 1000;
    // reports this close (metres) count as the same spot in a report's history
    var NEARBY = 30;

    var settings = null;
    var current = null;
    var control = null;
    var map_ref = null;
    // the snow markers, so that filtering does not go through every marker of the map
    var reports = [];
    var relative_format = null;

    function init(map, config) {
        settings = config;
        map_ref = map;
        current = SnowCore.isWindow(config.window) ? config.window : '3d';
        var from_link = new URLSearchParams(window.location.hash.replace('#', '')).get('snow');
        if (SnowCore.isWindow(from_link)) {
            current = from_link;
        }
        core.layer_handlers[config.layer] = {
            url: 'snow/data',
            parsed: onParsed,
            markerClasses: markerClasses,
            content: buildContent,
            uploads: true
        };
        core.fragment_params.push(function() {
            return isOn() && current != settings.window ? 'snow=' + current : '';
        });
        core.language_handlers.push(function() {
            relative_format = null;
            removeControl();
            updateControl();
            return false;
        });
        map.on('overlayadd overlayremove', updateControl);
        document.addEventListener('click', onRemoveClick);
        document.addEventListener('click', onTimelineClick);
    }

    function layerKey() {
        return 'layer' + settings.layer;
    }

    function isOn() {
        return core.layers[layerKey()] != undefined && map_ref.hasLayer(core.layers[layerKey()]);
    }

    function markerClasses(marker) {
        var time = SnowCore.reportTime(marker);
        var older = time != null && Date.now() - time > DAY;
        return 'snow-marker snow-state-' + (settings.states[marker.type] ? marker.type : 1) + (older ? ' snow-older' : '');
    }

    function onParsed() {
        reports = [];
        for (var id in core.markers) {
            if (String(core.markers[id].options.layer_id) === String(settings.layer)) {
                reports.push(core.markers[id]);
            }
        }
        apply();
    }

    /*
        Puts the reports of the window on the layer and takes the rest off. A report linked to (&m=)
        stays, whatever the window. The tap search keeps its own list of markers, so it is renewed.
    */
    function apply() {
        var group = core.layers[layerKey()];
        var tapped = core.tap_layers[layerKey()];
        if (tapped) {
            removeTapLayer(layerKey());
        }
        var range = SnowCore.windowRange(current);
        reports.forEach(function(marker) {
            var visible = SnowCore.inWindow(marker.options.marker_data, range) || String(marker.options.orig_id) === String(core.options.marker_id);
            if (visible && !group.hasLayer(marker)) {
                group.addLayer(marker);
            } else if (!visible && group.hasLayer(marker)) {
                group.removeLayer(marker);
            }
        });
        if (tapped) {
            addTapLayer(layerKey());
        }
        updateControl();
    }

    function setWindow(mode) {
        if (!SnowCore.isWindow(mode)) {
            return;
        }
        current = mode;
        apply();
        rewriteFragment();
    }

    /* ---- the control: time windows, a day, and a way to report ---- */

    function removeControl() {
        if (control) {
            control.remove();
            control = null;
        }
    }

    function updateControl() {
        if (!isOn()) {
            removeControl();
            return;
        }
        if (!control) {
            control = new (L.Control.extend({
                options: {position: 'topright'},
                onAdd: buildControl
            }))();
            control.addTo(map_ref);
        }
        var container = control.getContainer();
        container.querySelectorAll('[data-window]').forEach(function(button) {
            // the chosen one filled, in the app's own primary colour
            var on = button.getAttribute('data-window') == current;
            button.classList.toggle('btn-primary', on);
            button.classList.toggle('btn-outline-primary', !on);
        });
        var day = container.querySelector('input[type=date]');
        day.classList.toggle('border-primary', WINDOWS.indexOf(current) == -1);
        day.value = WINDOWS.indexOf(current) == -1 ? current : '';
        // what is on the layer, so the number always matches the map
        container.querySelector('.snow-filter-count').textContent = i18n('%{n} reports', {n: core.layers[layerKey()].getLayers().length});
    }

    function buildControl() {
        // the look of Leaflet's layers control, with the app's small Bootstrap buttons
        var container = L.DomUtil.create('div', 'leaflet-control-layers leaflet-control-layers-expanded snow-filter');
        L.DomEvent.disableClickPropagation(container);
        L.DomEvent.disableScrollPropagation(container);
        var title = L.DomUtil.create('div', 'snow-filter-title', container);
        L.DomUtil.create('span', '', title).textContent = '❄ ' + i18n('Winter maintenance');
        L.DomUtil.create('span', 'snow-filter-count', title);
        var windows = L.DomUtil.create('div', 'snow-filter-windows', container);
        WINDOWS.forEach(function(mode) {
            var button = L.DomUtil.create('button', 'btn btn-sm btn-outline-primary', windows);
            button.type = 'button';
            button.setAttribute('data-window', mode);
            button.textContent = i18n(WINDOW_LABELS[mode]);
            L.DomEvent.on(button, 'click', function() {
                setWindow(mode);
            });
        });
        var day_row = L.DomUtil.create('label', 'snow-filter-day', container);
        L.DomUtil.create('span', '', day_row).textContent = i18n('Day');
        var day = L.DomUtil.create('input', 'form-control form-control-sm', day_row);
        day.type = 'date';
        day.max = localDay(new Date());
        L.DomEvent.on(day, 'change', function() {
            if (day.value) {
                setWindow(day.value);
            }
        });
        // what a pale marker means, with one to show it
        var older = L.DomUtil.create('div', 'snow-filter-older small text-muted', container);
        L.DomUtil.create('span', 'snow-marker snow-state-1 snow-older', older).setAttribute('aria-hidden', 'true');
        L.DomUtil.create('span', '', older).textContent = ' ' + i18n('Pale: older than 24 hours');
        var report = L.DomUtil.create('a', 'btn btn-sm btn-primary btn-block mt-2', container);
        report.href = 'snow';
        report.textContent = '+ ' + i18n('Report a snowy path');
        return container;
    }

    function localDay(date) {
        var pad = function(n) {
            return (n < 10 ? '0' : '') + n;
        };
        return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate());
    }

    /* ---- sidebar ---- */

    function stateName(type) {
        return i18n(settings.states[type] || settings.states[1]);
    }

    // the state as on the map: its marker, and its name
    function badge(type) {
        return '<span class="snow-marker snow-state-' + escapeHtml(String(type)) + '" aria-hidden="true"></span> ' + escapeHtml(stateName(type));
    }

    function relative(time) {
        var minutes = Math.round((time - Date.now()) / 60000);
        if (relative_format == null) {
            relative_format = new Intl.RelativeTimeFormat(core.config.language, {numeric: 'auto'});
        }
        if (Math.abs(minutes) < 60) {
            return relative_format.format(minutes, 'minute');
        }
        if (Math.abs(minutes) < 48 * 60) {
            return relative_format.format(Math.round(minutes / 60), 'hour');
        }
        return relative_format.format(Math.round(minutes / 1440), 'day');
    }

    // written on every open: "2 hours ago" and the reports around it change
    function buildContent(marker, layer_id) {
        var time = SnowCore.reportTime(marker);
        var sources = {exif: 'from the photo', device: 'phone location', map: 'set on the map'};
        var content = '<div class="snow-sidebar"><h2>' + badge(marker.type) + shareButton() + '</h2>';
        if (marker.filename) {
            content = content + '<a href="' + safeUrl(getFilename(layer_id, marker.filename, false)) + '" target="_blank"><img src="' + safeUrl(getFilename(layer_id, marker.filename)) + '" alt="' + escapeHtml(stateName(marker.type)) + '" class="img-fluid"></a>';
        }
        content = content + '<dl>';
        if (time != null) {
            content = content + '<dt>' + i18n(marker.taken_at ? 'Photo taken' : 'Reported on') + '</dt><dd>' + escapeHtml(SnowCore.formatTime(new Date(time), core.config.language, true)) + ' (' + escapeHtml(relative(time)) + ')</dd>';
        }
        if (sources[marker.location_source]) {
            content = content + '<dt>' + i18n('Location') + '</dt><dd>' + i18n(sources[marker.location_source]) + '</dd>';
        }
        content = content + '</dl>' + buildTimeline(marker, layer_id);
        if (settings.admin) {
            content = content + '<button type="button" class="btn btn-outline-danger btn-sm snow-remove" data-id="' + escapeHtml(String(marker.id)) + '">' + i18n('Remove report') + '</button>';
        }
        return content + '</div>';
    }

    // how the spot changed: every report of the season within NEARBY metres, whatever the window, newest first
    function buildTimeline(marker, layer_id) {
        var here = L.latLng(marker.lat, marker.lon);
        var rows = reports.filter(function(other) {
            return here.distanceTo(other.getLatLng()) <= NEARBY;
        }).map(function(other) {
            return other.options.marker_data;
        }).sort(function(a, b) {
            return SnowCore.reportTime(b) - SnowCore.reportTime(a);
        });
        if (rows.length < 2) {
            return '';
        }
        var html = '<strong>' + i18n('At this spot') + '</strong><table class="table table-sm snow-timeline">';
        rows.forEach(function(row) {
            var time = SnowCore.reportTime(row);
            html = html + '<tr data-snow-id="' + escapeHtml(String(row.id)) + '"' + (String(row.id) === String(marker.id) ? ' class="current"' : '') + '>';
            html = html + '<td>' + (time != null ? escapeHtml(SnowCore.formatTime(new Date(time), core.config.language)) : '') + '</td><td>' + badge(row.type) + '</td>';
            html = html + '<td>' + (row.filename ? '<img src="' + safeUrl(getFilename(layer_id, row.filename)) + '" alt="" loading="lazy">' : '') + '</td></tr>';
        });
        return html + '</table>';
    }

    function onTimelineClick(event) {
        var row = event.target.closest('.snow-timeline tr[data-snow-id]');
        if (!row || row.classList.contains('current')) {
            return;
        }
        var id = row.getAttribute('data-snow-id');
        // an older report may be outside the window: it is shown while open (see apply)
        core.options.marker_id = id;
        apply();
        openMarker(id);
    }

    // admins take down a report that does not belong on the map
    function onRemoveClick(event) {
        var button = event.target.closest('.snow-remove');
        if (!button) {
            return;
        }
        if (!button.classList.contains('toconfirm')) {
            button.classList.add('toconfirm');
            button.textContent = i18n('Click again to remove.');
            return;
        }
        var id = button.getAttribute('data-id');
        var token = qs('input[name="_token"]');
        button.disabled = true;
        fetch('snow/' + encodeURIComponent(id) + '/remove', {
            method: 'POST',
            headers: {
                'Accept': 'application/json',
                'X-CSRF-TOKEN': token ? token.value : ''
            },
            credentials: 'same-origin'
        }).then(function(response) {
            return response.json();
        }).then(function(data) {
            if (!data.success) {
                throw new Error('not removed');
            }
            var marker = core.markers[id];
            if (marker) {
                core.layers[layerKey()].removeLayer(marker);
                reports.splice(reports.indexOf(marker), 1);
                delete core.markers[id];
            }
            closeSidebar();
            updateControl();
        }).catch(function() {
            button.disabled = false;
            showSidebarMessage(i18n('Something failed. Please try again.'));
        });
    }

    return {
        init: init
    };
})();
