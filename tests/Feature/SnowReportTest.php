<?php

namespace Tests\Feature;

use App\Models\Marker;
use App\Models\User;
use Carbon\Carbon;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

/*
    Snow reports (map.snow): sending, refusing, the season's data and removal by an admin.
    The snow setup is given here, so the tests do not depend on the city's config/map.php.
*/
class SnowReportTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        Storage::fake('local');
        config([
            // rate limits counted in memory, per test, not in the app's file cache
            'cache.limiter' => 'array',
            'map.layers.98' => ['type' => 'marker', 'name' => 'Snow', 'class' => 'snow'],
            'map.snow' => ['layer' => 98, 'rate_limit' => 1000],
            'map.admins' => ['admin@example.com'],
            'map.bounding_box' => '48.086565298417796,16.9573974609375,48.253026757626124,17.238235473632812',
        ]);
        Carbon::setTestNow(Carbon::parse('2026-12-01 08:00:00', 'Europe/Bratislava'));
    }

    protected function tearDown(): void
    {
        Carbon::setTestNow();
        parent::tearDown();
    }

    private function photo(): UploadedFile
    {
        return UploadedFile::fake()->image('snow.jpg', 800, 600);
    }

    private function report(array $fields)
    {
        return $this->postJson('/snow/report', $fields + ['photo' => $this->photo(), 'state' => 1]);
    }

    public function test_the_page_is_there()
    {
        $this->get('/snow')->assertOk()->assertSee('csrf-token', false);
    }

    public function test_a_report_is_on_the_map_at_once()
    {
        $this->report(['lat' => 48.1486, 'lon' => 17.1077, 'location_source' => 'device', 'taken_at' => '2026-12-01T06:30:00Z', 'state' => 2])
            ->assertOk()->assertJson(['success' => 1]);
        $marker = Marker::sole();
        $this->assertSame(98, (int) $marker->layer_id);
        $this->assertSame(2, (int) $marker->type);
        $this->assertSame(1, (int) $marker->approved);
        $this->assertSame('device', $marker->location_source);
        $this->assertSame('2026-12-01 06:30:00', $marker->taken_at->utc()->format('Y-m-d H:i:s'));
        Storage::disk('local')->assertExists('public/uploads/'.$marker->filename);
        $this->getJson('/snow/data')->assertOk()->assertJsonCount(1, 'markers')->assertJsonPath('markers.0.id', $marker->id);
    }

    public function test_the_photo_places_a_report_sent_without_a_position()
    {
        $photo = new UploadedFile(base_path('tests/fixtures/snow-gps.jpg'), 'snow.jpg', 'image/jpeg', null, true);
        $this->postJson('/snow/report', ['photo' => $photo, 'state' => 1])->assertOk();
        $marker = Marker::sole();
        $this->assertEqualsWithDelta(48.1486, (float) $marker->lat, 0.00001);
        $this->assertEqualsWithDelta(17.1077, (float) $marker->lon, 0.00001);
        $this->assertSame('exif', $marker->location_source);
        // 07:42:13 at +01:00
        $this->assertSame('2026-12-01 06:42:13', $marker->taken_at->utc()->format('Y-m-d H:i:s'));
    }

    public function test_reports_that_cannot_be_placed_or_are_old_are_refused()
    {
        $this->report([])->assertStatus(422)->assertJsonPath('errors.lat.0', 'no_location');
        $this->report(['lat' => 48.7164, 'lon' => 21.2611])->assertStatus(422)->assertJsonPath('errors.lat.0', 'outside_area');
        $this->report(['lat' => 48.1486, 'lon' => 17.1077, 'taken_at' => '2026-11-28T08:00:00Z'])->assertStatus(422)->assertJsonPath('errors.taken_at.0', 'photo_too_old');
        $this->report(['lat' => 48.1486, 'lon' => 17.1077, 'state' => 9])->assertStatus(422);
        $this->assertSame(0, Marker::count());
    }

    public function test_a_small_file_claiming_a_huge_picture_is_refused_before_decoding()
    {
        // a PNG header saying 20000 x 20000 pixels, about 1.6 GB for GD, in a few dozen bytes
        $path = tempnam(sys_get_temp_dir(), 'snow').'.png';
        $ihdr = 'IHDR'.pack('NNCCCCC', 20000, 20000, 8, 2, 0, 0, 0);
        file_put_contents($path, "\x89PNG\r\n\x1a\n".pack('N', 13).$ihdr.pack('N', crc32($ihdr)).pack('N', 0).'IEND'.pack('N', crc32('IEND')));
        $photo = new UploadedFile($path, 'huge.png', 'image/png', null, true);
        $this->postJson('/snow/report', ['photo' => $photo, 'state' => 1, 'lat' => 48.1486, 'lon' => 17.1077])
            ->assertStatus(422)->assertJsonPath('errors.photo.0', 'photo_too_large');
        $this->assertSame(0, Marker::count());
    }

    public function test_only_saved_reports_count_towards_the_limit()
    {
        config(['map.snow.rate_limit' => 2]);
        $this->report(['lat' => 48.7164, 'lon' => 21.2611])->assertStatus(422);
        $this->report(['lat' => 48.7164, 'lon' => 21.2611])->assertStatus(422);
        $this->report(['lat' => 48.1486, 'lon' => 17.1077])->assertOk();
        $this->report(['lat' => 48.1486, 'lon' => 17.1077])->assertOk();
        $this->report(['lat' => 48.1486, 'lon' => 17.1077])->assertStatus(429);
        $this->assertSame(2, Marker::count());
    }

    public function test_a_photo_time_in_the_future_becomes_now()
    {
        $this->report(['lat' => 48.1486, 'lon' => 17.1077, 'taken_at' => '2026-12-05T08:00:00Z'])->assertOk();
        $this->assertTrue(Marker::sole()->taken_at->equalTo(Carbon::now()));
    }

    public function test_only_admins_remove_reports()
    {
        $this->report(['lat' => 48.1486, 'lon' => 17.1077])->assertOk();
        $marker = Marker::sole();

        $this->postJson("/snow/{$marker->id}/remove")->assertForbidden();
        $visitor = User::forceCreate(['name' => 'Visitor', 'email' => 'visitor@example.com', 'password' => 'x']);
        $this->actingAs($visitor)->postJson("/snow/{$marker->id}/remove")->assertForbidden();
        $this->assertSame(0, (int) $marker->fresh()->deleted);

        $this->actingAs($visitor)->get('/')->assertOk()->assertSee('"admin":false', false);
        $admin = User::forceCreate(['name' => 'Admin', 'email' => 'admin@example.com', 'password' => 'x']);
        // the map shows admins the remove button
        $this->actingAs($admin)->get('/')->assertOk()->assertSee('"admin":true', false);
        $this->actingAs($admin)->postJson("/snow/{$marker->id}/remove")->assertOk()->assertJson(['success' => 1]);
        $this->assertSame(1, (int) $marker->fresh()->deleted);
        // the photo is no longer served either
        Storage::disk('local')->assertMissing('public/uploads/'.$marker->filename);
        $this->getJson('/snow/data')->assertOk()->assertJsonCount(0, 'markers');
    }

    public function test_reports_of_other_layers_are_not_removed()
    {
        $other = Marker::forceCreate(['layer_id' => 99, 'type' => 1, 'lat' => 48.1, 'lon' => 17.1, 'name' => 'tip', 'description' => '', 'filename' => '', 'url' => '', 'email' => '', 'approved' => 1, 'outdated' => 0, 'deleted' => 0]);
        $admin = User::forceCreate(['name' => 'Admin', 'email' => 'admin@example.com', 'password' => 'x']);
        $this->actingAs($admin)->postJson("/snow/{$other->id}/remove")->assertNotFound();
        $this->assertSame(0, (int) $other->fresh()->deleted);
    }

    public function test_the_season_ends()
    {
        $this->report(['lat' => 48.1486, 'lon' => 17.1077])->assertOk();
        Carbon::setTestNow(Carbon::now()->addDays(121));
        $this->getJson('/snow/data')->assertOk()->assertJsonCount(0, 'markers');
    }

    public function test_switched_off_without_config()
    {
        config(['map.snow' => null]);
        $this->get('/snow')->assertNotFound();
        $this->getJson('/snow/data')->assertNotFound();
    }
}
