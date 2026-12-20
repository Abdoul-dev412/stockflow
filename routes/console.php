<?php

use Illuminate\Foundation\Inspiring;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Schedule;

Artisan::command('inspire', function () {
    $this->comment(Inspiring::quote());
})->purpose('Display an inspiring quote');

Schedule::command('stock:verify')->dailyAt('02:00')->withoutOverlapping();
Schedule::command('audit:verify')->dailyAt('02:15')->withoutOverlapping();
Schedule::command('anomalies:detect')->dailyAt('03:00')->withoutOverlapping();
