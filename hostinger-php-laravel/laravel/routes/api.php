<?php

use Illuminate\Support\Facades\Route;
use App\Http\Controllers\Api\{
    AuthController,
    BranchController,
    CmsController,
    ComplaintController,
    CustomerController,
    InstallController,
    InvoiceController,
    NcrController,
    PackageController,
    PublicSiteController
};

/*
|--------------------------------------------------------------------------
| NexGen ISP Platform — Laravel 11/12 API Routes
|--------------------------------------------------------------------------
| Drop this file into your Laravel project's routes/api.php.
| Point your compiled React dist/ bundle into Laravel's public/ folder
| and add a web fallback route returning public/index.html.
*/

Route::get('/health', fn () => response()->json(['status' => 'ok', 'stack' => 'laravel-mysql']));
Route::get('/public/site-data', [PublicSiteController::class, 'siteData']);
Route::get('/v1/coverage/check', [PublicSiteController::class, 'checkCoverage']);

// Install Wizard (locked automatically once storage/app/install.lock exists)
Route::prefix('install')->group(function () {
    Route::get('/status', [InstallController::class, 'status']);
    Route::get('/checks', [InstallController::class, 'checks']);
    Route::post('/test-db', [InstallController::class, 'testDb']);
    Route::post('/complete', [InstallController::class, 'complete']);
});

// Public NCR Submission & Auth
Route::post('/ncr', [NcrController::class, 'storePublic']);
Route::post('/auth/claim-admin', [AuthController::class, 'claimAdmin']);
Route::post('/auth/login', [AuthController::class, 'login']);
Route::post('/auth/register', [AuthController::class, 'registerCustomer']);
Route::post('/auth/google-customer', [AuthController::class, 'googleCustomer']);

// Authenticated Routes (Bearer token verified against auth_sessions)
Route::middleware('nexgen.auth')->group(function () {
    Route::get('/bootstrap', [PublicSiteController::class, 'bootstrap']);

    // Customer Portal & Profile Gate
    Route::patch('/customer/profile', [CustomerController::class, 'updateOwnProfile']);
    Route::post('/customer/connection-request', [NcrController::class, 'storeFromPortal']);

    // Website CMS, Modules, AdSense & Revisions (Super Admin)
    Route::get('/cms/revisions', [CmsController::class, 'revisions']);
    Route::get('/cms/revisions/{id}', [CmsController::class, 'showRevision']);
    Route::put('/cms', [CmsController::class, 'update']);
    Route::post('/cms/revisions/{id}/restore', [CmsController::class, 'restore']);
    Route::post('/cms/reset', [CmsController::class, 'reset']);

    // Branches & Packages
    Route::post('/branches', [BranchController::class, 'store']);
    Route::patch('/branches/{id}', [BranchController::class, 'update']);
    Route::patch('/branches/{id}/modules', [BranchController::class, 'updateModules']);
    Route::post('/packages', [PackageController::class, 'store']);
    Route::patch('/packages/{id}', [PackageController::class, 'update']);

    // NCR Requests & A4 PDF Admin Workflow
    Route::get('/ncr', [NcrController::class, 'index']);
    Route::patch('/ncr/{id}', [NcrController::class, 'update']);
    Route::delete('/ncr/{id}', [NcrController::class, 'destroy']);

    // Complaints & Staff Replies
    Route::post('/complaints', [ComplaintController::class, 'store']);
    Route::patch('/complaints/{id}', [ComplaintController::class, 'update']);
    Route::post('/complaints/{id}/messages', [ComplaintController::class, 'addMessage']);

    // Billing & Customers
    Route::post('/customers', [CustomerController::class, 'store']);
    Route::patch('/customers/{id}', [CustomerController::class, 'update']);
    Route::post('/invoices', [InvoiceController::class, 'store']);
    Route::post('/invoices/{id}/pay', [InvoiceController::class, 'pay']);
});
