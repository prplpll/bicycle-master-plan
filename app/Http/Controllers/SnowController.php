<?php

namespace App\Http\Controllers;

use App\Helpers\Helper;
use App\Models\Marker;
use App\Services\SnowPhoto;
use Carbon\Carbon;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\Facades\Storage;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

/*
    Snow reports: a photo of a bike path that is not cleared, sent from the /snow page, shown on
    the map's snow layer straight away. Admins remove what does not belong there afterwards.
    Switched on by map.snow in config/map.php, see the README.
*/
class SnowController extends Controller
{
    // marker type => state of the path
    public const STATES = [1 => 'snow', 2 => 'ice', 3 => 'partly', 4 => 'cleared'];

    public const LOCATION_SOURCES = ['exif', 'device', 'map'];

    public function form()
    {
        $snow = Helper::snow();
        abort_unless($snow, 404);

        return view('snow', ['snow' => $snow, 'states' => self::STATES]);
    }

    public function report(Request $request)
    {
        $snow = Helper::snow();
        abort_unless($snow, 404);
        $request->validate([
            // the page sends a JPEG made in the browser, other senders may send the phone's original
            'photo' => 'required|file|max:15360|mimetypes:image/jpeg,image/png,image/webp',
            'state' => ['required', 'integer', Rule::in(array_keys(self::STATES))],
            'lat' => 'nullable|required_with:lon|numeric|between:-90,90',
            'lon' => 'nullable|required_with:lat|numeric|between:-180,180',
            'location_source' => ['nullable', Rule::in(self::LOCATION_SOURCES)],
            'taken_at' => 'nullable|date',
        ]);
        // only reports that are saved count, so a rider whose first tries were refused can still send
        $limit_key = 'snow-report:'.$request->ip();
        if (RateLimiter::tooManyAttempts($limit_key, (int) $snow['rate_limit'])) {
            return response()->json(['message' => 'too_many'], 429);
        }
        $file = $request->file('photo');
        // the size is read from the header: a small file can claim a huge picture that GD would run out of memory on
        $size = @getimagesize($file->getRealPath());
        if (! $size or $size[0] * $size[1] > SnowPhoto::MAX_PIXELS) {
            throw ValidationException::withMessages(['photo' => 'photo_too_large']);
        }
        $exif = SnowPhoto::read($file->getRealPath());

        // where: what the page worked out, otherwise the photo's own GPS
        if ($request->filled('lat')) {
            $lat = (float) $request->lat;
            $lon = (float) $request->lon;
            $source = $request->location_source ?: 'map';
        } elseif ($exif['lat'] !== null) {
            $lat = $exif['lat'];
            $lon = $exif['lon'];
            $source = 'exif';
        } else {
            throw ValidationException::withMessages(['lat' => 'no_location']);
        }
        if (! $this->inBoundingBox($lat, $lon)) {
            throw ValidationException::withMessages(['lat' => 'outside_area']);
        }

        // when: the time the photo was taken, never in the future, and not from an older snowfall
        $taken_at = null;
        if ($request->filled('taken_at')) {
            try {
                $taken_at = Carbon::parse($request->taken_at)->utc();
            } catch (\Throwable $e) {
                $taken_at = null;
            }
        }
        $taken_at = $taken_at ?? $exif['taken_at'];
        $now = Carbon::now('UTC');
        if ($taken_at !== null and $taken_at->greaterThan($now)) {
            $taken_at = $now;
        }
        if ($taken_at !== null and $taken_at->lessThan($now->copy()->subHours($snow['max_photo_age_hours']))) {
            throw ValidationException::withMessages(['taken_at' => 'photo_too_old']);
        }

        $marker = new Marker;
        $marker->layer_id = $snow['layer'];
        $marker->type = (int) $request->state;
        $marker->lat = $lat;
        $marker->lon = $lon;
        $marker->name = '';
        $marker->description = '';
        $marker->url = '';
        $marker->email = '';
        $marker->filename = SnowPhoto::store($file, $exif['orientation'], (int) $snow['photo_size']);
        // shown at once, admins take down what does not belong there
        $marker->approved = 1;
        $marker->outdated = 0;
        $marker->deleted = 0;
        $marker->taken_at = $taken_at;
        $marker->location_source = $source;
        $marker->save();
        RateLimiter::hit($limit_key, 3600);

        return response()->json(['success' => 1, 'id' => $marker->id, 'lat' => $lat, 'lon' => $lon]);
    }

    /**
     * The season's reports, the map filters them by time itself. Cached briefly only, unlike
     * /data/layer, so that a new report shows up within a minute.
     */
    public function data()
    {
        $snow = Helper::snow();
        abort_unless($snow, 404);
        $markers = Marker::where(['layer_id' => $snow['layer'], 'approved' => 1, 'deleted' => 0])
            ->where('created_at', '>=', Carbon::now()->subDays($snow['season_days']))
            ->orderBy('created_at')
            ->get(['id', 'layer_id', 'type', 'lat', 'lon', 'filename', 'outdated', 'created_at', 'taken_at', 'location_source']);

        return response()->json(['markers' => $markers, 'paths' => []]);
    }

    public function remove(Request $request, $id)
    {
        $snow = Helper::snow();
        abort_unless($snow, 404);
        abort_unless(Helper::isAdmin(), 403);
        $marker = Marker::where(['id' => $id, 'layer_id' => $snow['layer']])->firstOrFail();
        $marker->deleted = 1;
        $marker->save();
        // the photo is what may not be shown (a face, a number plate), so it goes too, not only the marker
        if ($marker->filename) {
            Storage::delete('public/uploads/'.$marker->filename);
        }

        return response()->json(['success' => 1]);
    }

    private function inBoundingBox(float $lat, float $lon): bool
    {
        $box = array_map('floatval', explode(',', (string) config('map.bounding_box')));
        if (count($box) != 4) {
            return true;
        }

        return $lat >= $box[0] and $lat <= $box[2] and $lon >= $box[1] and $lon <= $box[3];
    }
}
