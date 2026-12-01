<!doctype html>
<html lang="{{config('map.language')}}">
    <head>
        <meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
        <meta name="csrf-token" content="{{ csrf_token() }}">
        <meta name="theme-color" content="#0b3a5b">
        <title>❄ {{config('map.name')}}</title>
        <link rel="shortcut icon" href="{{asset('images/'.config('map.image'))}}"/>
        <link rel="stylesheet" href="{{asset('css/bootstrap.min.css')}}" />
        <link rel="stylesheet" href="{{asset('css/leaflet.css')}}" />
        <link rel="stylesheet" href="{{asset('css/snow.css')}}?v={{filemtime(public_path('css/snow.css'))}}">
    </head>
    <body class="snow-page">
        <header class="snow-header">
            <a href="{{route('map')}}" class="snow-back" data-i18n="Map">Map</a>
            <h1><span aria-hidden="true">❄</span> <span data-i18n="Report a snowy bike path">Report a snowy bike path</span></h1>
        </header>
        <main class="snow-main" id="snow-form">
            <section class="snow-step" id="step-photo">
                <label class="btn btn-primary btn-lg btn-block snow-camera">
                    <span aria-hidden="true">📷</span> <span data-i18n="Take a photo">Take a photo</span>
                    <input type="file" accept="image/*" capture="environment" id="photo-camera" hidden>
                </label>
                <label class="snow-gallery">
                    <span data-i18n="or choose one from the gallery">or choose one from the gallery</span>
                    <input type="file" accept="image/*" id="photo-gallery" hidden>
                </label>
                <figure class="snow-preview d-none" id="preview">
                    <img alt="" id="preview-image">
                    <figcaption id="preview-time"></figcaption>
                </figure>
            </section>

            <section class="snow-step d-none" id="step-location">
                <div class="snow-location-status" id="location-status" aria-live="polite"></div>
                <div class="snow-picker" id="picker">
                    <div id="picker-map"></div>
                    <div class="snow-pin" aria-hidden="true"></div>
                </div>
                <div class="snow-picking d-none" id="picking">
                    <p data-i18n="Move the map so that the pin points at the place in the photo">Move the map so that the pin points at the place in the photo</p>
                    <button type="button" class="btn btn-success btn-block" id="picked" data-i18n="This is the place">This is the place</button>
                </div>
            </section>

            <section class="snow-step d-none" id="step-state">
                <h2 data-i18n="What is the path like?">What is the path like?</h2>
                <div class="snow-states" role="radiogroup">
                    @foreach ($states as $value => $state)
                        <label class="snow-state snow-state-{{$state}}">
                            <input type="radio" name="state" value="{{$value}}">
                            <span class="snow-state-icon" aria-hidden="true"></span>
                            <span class="snow-state-name" data-i18n="snow-state-{{$state}}">{{$state}}</span>
                        </label>
                    @endforeach
                </div>
            </section>

            <div class="snow-error d-none" id="error" role="alert"></div>

            <button type="button" class="btn btn-primary btn-lg btn-block snow-send d-none" id="send" disabled data-i18n="Send report">Send report</button>
        </main>

        <main class="snow-main snow-done d-none" id="snow-done">
            <div class="snow-done-icon" aria-hidden="true">✓</div>
            <p class="lead" data-i18n="Thank you! The report is on the map.">Thank you! The report is on the map.</p>
            <a class="btn btn-primary btn-lg btn-block" id="show-on-map" href="{{route('map')}}" data-i18n="Show on the map">Show on the map</a>
            <button type="button" class="btn btn-outline-primary btn-block" id="again" data-i18n="Report another">Report another</button>
        </main>

        <script src="{{asset('js/leaflet.js')}}"></script>
        <script src="{{asset('js/i18n.min.js')}}"></script>
        <script src="{{asset('translations/'.config('map.language').'.js')}}"></script>
        <script src="{{asset('js/snow-core.js')}}?v={{filemtime(public_path('js/snow-core.js'))}}"></script>
        <script>
            i18n.translator.add(translation);
            window.SNOW = {!! json_encode([
                'report_url' => route('snow.report'),
                'map_url' => route('map'),
                'layer' => $snow['layer'],
                'language' => config('map.language'),
                'bounding_box' => config('map.bounding_box'),
                'center' => config('map.center'),
                'zoom' => config('map.zoom'),
                'tiles' => ['url' => config('map.layers.0.url'), 'options' => config('map.layers.0.options', [])],
                'max_photo_age_hours' => $snow['max_photo_age_hours'],
                'photo_size' => $snow['photo_size'],
            ]) !!};
        </script>
        <script src="{{asset('js/snow-report.js')}}?v={{filemtime(public_path('js/snow-report.js'))}}"></script>
    </body>
</html>
