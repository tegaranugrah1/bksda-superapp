<?php

use App\Http\Controllers\Api\SystemRouteController;
use Illuminate\Support\Facades\Route;

Route::get('/', [SystemRouteController::class, 'root']);
