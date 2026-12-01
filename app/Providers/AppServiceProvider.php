<?php

namespace App\Providers;

use App\Helpers\Helper;
use Illuminate\Cache\RateLimiting\Limit;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\ServiceProvider;

class AppServiceProvider extends ServiceProvider
{
    /**
     * Register any application services.
     */
    public function register(): void
    {
        //
    }

    /**
     * Bootstrap any application services.
     */
    public function boot(): void
    {
        Schema::defaultStringLength(191);
        // snow reports go on the map unreviewed, so one visitor can only send so many
        RateLimiter::for('snow', function (Request $request) {
            return Limit::perHour((int) (Helper::snow()['rate_limit'] ?? 10))->by($request->ip());
        });
    }
}
