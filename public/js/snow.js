/*
    The snow layer on the map (config map.snow): reports of bike paths that are not cleared.

    The layer is loaded from /snow/data (a whole season, cached for a minute) instead of the day
    cached /data/layer, and shown through a time window: the last 24 hours, 3 or 7 days, the whole
    season, or one chosen day. The window is kept in the address as &snow=7d or &snow=2026-12-01.
    main.js asks isLayer() where a layer is loaded, styled, described and where its photos are.
*/
var snow = (function() {
    var STATES = {1: 'snow', 2: 'ice', 3: 'partly', 4: 'cleared'};
    var WINDOWS = ['24h', '3d', '7d', 'season'];
    var WINDOW_LABELS = {'24h': '24 h', '3d': '3 days', '7d': '7 days', 'season': 'Season'};
    var DAY = 24 * 3600 * 1000;

    var settings = null;
    var current = null;
    var control = null;
    var map_ref = null;

    function init(map, config) {
        if (!config || config.layer == undefined) {
            return;
        }
        settings = config;
        map_ref = map;
        current = SnowCore.isWindow(config.window) ? config.window : '3d';
        var from_link = new URLSearchParams(window.location.hash.replace('#', '')).get('snow');
        if (SnowCore.isWindow(from_link)) {
            current = from_link;
        }
        core.fragment_params.push(function() {
            return isOn() && current != settings.window ? 'snow=' + current : '';
        });
        core.language_handlers.push(function() {
            if (control) {
                control.remove();
                control = null;
                updateControl();
            }
            return false;
        });
        map.on('overlayadd overlayremove', updateControl);
        document.addEventListener('click', onRemoveClick);
        document.addEventListener('click', onTimelineClick);
    }

    function layerKey() {
        return 'layer' + settings.layer;
    }

    function isLayer(layer_id) {
        return settings != null && String(layer_id) === String(settings.layer);
    }

    function isOn() {
        return settings != null && core.layers[layerKey()] != undefined && map_ref.hasLayer(core.layers[layerKey()]);
    }

    function dataUrl() {
        return 'snow/data';
    }

    function markerClasses(marker) {
        var time = SnowCore.reportTime(marker);
        var older = time != null && Date.now() - time > DAY;
        return 'snow-report snow-state-' + (STATES[marker.type] ? marker.type : 1) + (older ? ' snow-older' : '');
    }

    function snowMarkers() {
        var list = [];
        for (var id in core.markers) {
            if (isLayer(core.markers[id].options.layer_id)) {
                list.push(core.markers[id]);
            }
        }
        return list;
    }

    // called by parseLayer() once the reports are on the layer, before it is shown
    function onParsed() {
        apply();
    }

    /*
        Puts the reports of the window on the layer and takes the rest off. A report linked to (&m=)
        stays, whatever the window. The tap search keeps its own list of markers, so it is renewed.
    */
    function apply() {
        if (settings == null) {
            return;
        }
        var group = core.layers[layerKey()];
        var tapped = core.tap_layers[layerKey()];
        if (tapped) {
            removeTapLayer(layerKey());
        }
        var range = SnowCore.windowRange(current);
        var shown = 0;
        snowMarkers().forEach(function(marker) {
            var visible = SnowCore.inWindow(marker.options.marker_data, range) || String(marker.options.orig_id) === String(core.options.marker_id);
            if (visible) {
                shown++;
                if (!group.hasLayer(marker)) {
                    group.addLayer(marker);
                }
            } else if (group.hasLayer(marker)) {
                group.removeLayer(marker);
            }
        });
        if (tapped) {
            addTapLayer(layerKey());
        }
        updateControl(shown);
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

    function updateControl(shown) {
        if (settings == null) {
            return;
        }
        if (!isOn()) {
            if (control) {
                control.remove();
                control = null;
            }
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
            button.classList.toggle('active', button.getAttribute('data-window') == current);
        });
        var day = container.querySelector('input[type=date]');
        day.classList.toggle('active', WINDOWS.indexOf(current) == -1);
        day.value = WINDOWS.indexOf(current) == -1 ? current : '';
        if (typeof shown != 'number') {
            var range = SnowCore.windowRange(current);
            shown = snowMarkers().filter(function(marker) {
                return SnowCore.inWindow(marker.options.marker_data, range);
            }).length;
        }
        container.querySelector('.snow-filter-count').textContent = i18n('%{n} reports', {n: shown});
    }

    function buildControl() {
        var container = L.DomUtil.create('div', 'snow-filter');
        L.DomEvent.disableClickPropagation(container);
        L.DomEvent.disableScrollPropagation(container);
        var title = L.DomUtil.create('div', 'snow-filter-title', container);
        var name = L.DomUtil.create('span', '', title);
        name.textContent = '❄ ' + i18n('Winter maintenance');
        L.DomUtil.create('span', 'snow-filter-count', title);
        var windows = L.DomUtil.create('div', 'snow-filter-windows', container);
        WINDOWS.forEach(function(mode) {
            var button = L.DomUtil.create('button', '', windows);
            button.type = 'button';
            button.setAttribute('data-window', mode);
            button.textContent = i18n(WINDOW_LABELS[mode]);
            L.DomEvent.on(button, 'click', function() {
                setWindow(mode);
            });
        });
        var day_row = L.DomUtil.create('label', 'snow-filter-day', container);
        var day_label = L.DomUtil.create('span', '', day_row);
        day_label.textContent = i18n('Day');
        var day = L.DomUtil.create('input', '', day_row);
        day.type = 'date';
        day.max = localDay(new Date());
        L.DomEvent.on(day, 'change', function() {
            if (day.value) {
                setWindow(day.value);
            }
        });
        var report = L.DomUtil.create('a', 'snow-filter-report', container);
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
        return i18n('snow-state-' + (STATES[type] || 'snow'));
    }

    function relative(time) {
        var minutes = Math.round((time - Date.now()) / 60000);
        var format = new Intl.RelativeTimeFormat(core.config.language, {numeric: 'auto'});
        if (Math.abs(minutes) < 60) {
            return format.format(minutes, 'minute');
        }
        if (Math.abs(minutes) < 48 * 60) {
            return format.format(Math.round(minutes / 60), 'hour');
        }
        return format.format(Math.round(minutes / 1440), 'day');
    }

    function buildContent(marker, layer_id) {
        var time = SnowCore.reportTime(marker);
        var sources = {exif: 'from the photo', device: 'phone location', map: 'set on the map'};
        var content = '<div class="snow-sidebar"><h2><span class="snow-badge snow-state-' + escapeHtml(String(marker.type)) + '">' + escapeHtml(stateName(marker.type)) + '</span>';
        content = content + '<button class="btn btn-lg btn-outline-dark float-right share" data-toggle="tooltip" data-placement="bottom" title="' + i18n('Copy link to clipboard') + '">' + SHARE_ICON + ' <span data-i18n="Share">' + i18n('Share') + '</span></button></h2>';
        if (marker.filename) {
            content = content + '<a href="' + safeUrl(getFilename(layer_id, marker.filename, false)) + '" target="_blank"><img src="' + safeUrl(getFilename(layer_id, marker.filename)) + '" alt="' + escapeHtml(stateName(marker.type)) + '" class="img-fluid"></a>';
        }
        content = content + '<dl>';
        if (time != null) {
            var when = new Intl.DateTimeFormat(core.config.language, {weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit'}).format(new Date(time));
            content = content + '<dt>' + i18n(marker.taken_at ? 'Photo taken' : 'Reported on') + '</dt><dd>' + escapeHtml(when) + ' (' + escapeHtml(relative(time)) + ')</dd>';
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

    /*
        How the spot changed: every report of the season within NEARBY metres, whatever the time
        window, newest first. A row opens that report.
    */
    var NEARBY = 30;

    function buildTimeline(marker, layer_id) {
        var here = L.latLng(marker.lat, marker.lon);
        var rows = snowMarkers().filter(function(other) {
            return here.distanceTo(other.getLatLng()) <= NEARBY;
        }).map(function(other) {
            return other.options.marker_data;
        }).sort(function(a, b) {
            return SnowCore.reportTime(b) - SnowCore.reportTime(a);
        });
        if (rows.length < 2) {
            return '';
        }
        var format = new Intl.DateTimeFormat(core.config.language, {day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit'});
        var html = '<strong>' + i18n('At this spot') + '</strong><table class="table table-sm snow-timeline">';
        rows.forEach(function(row) {
            var time = SnowCore.reportTime(row);
            var current_row = String(row.id) === String(marker.id);
            html = html + '<tr data-snow-id="' + escapeHtml(String(row.id)) + '"' + (current_row ? ' class="current"' : '') + '><td>' + (time != null ? escapeHtml(format.format(new Date(time))) : '') + '</td>';
            html = html + '<td><span class="snow-badge snow-state-' + escapeHtml(String(row.type)) + '">' + escapeHtml(stateName(row.type)) + '</span></td>';
            html = html + '<td>' + (row.filename ? '<img src="' + safeUrl(getFilename(layer_id, row.filename)) + '" alt="" loading="lazy">' : '') + '</td></tr>';
        });
        return html + '</table>';
    }

    function onTimelineClick(event) {
        var row = event.target.closest ? event.target.closest('.snow-timeline tr[data-snow-id]') : null;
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
        var button = event.target.closest ? event.target.closest('.snow-remove') : null;
        if (!button) {
            return;
        }
        if (!button.classList.contains('toconfirm')) {
            button.classList.add('toconfirm');
            button.textContent = i18n('Click again to confirm.');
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
                delete core.markers[id];
            }
            closeSidebar();
            apply();
        }).catch(function() {
            button.disabled = false;
            showSidebarMessage(i18n('Something failed. Please try again.'));
        });
    }

    return {
        init: init,
        isLayer: isLayer,
        dataUrl: dataUrl,
        markerClasses: markerClasses,
        onParsed: onParsed,
        buildContent: buildContent,
        setWindow: setWindow
    };
})();
