<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration {
    public function up(): void
    {
        Schema::create('branches', function (Blueprint $table) {
            $table->id();
            $table->string('name', 160);
            $table->string('code', 32)->unique();
            $table->string('prefix', 32);
            $table->string('city', 120)->index();
            $table->text('address');
            $table->string('phone', 64);
            $table->string('email', 160);
            $table->json('smtp_json')->nullable();
            $table->json('whatsapp_json')->nullable();
            $table->json('payment_gateway_json')->nullable();
            $table->json('social_links_json')->nullable();
            $table->json('allowed_modules_json')->nullable();
            $table->text('services_summary')->nullable();
            $table->text('invoice_notes')->nullable();
            $table->text('bank_accounts_text')->nullable();
            $table->decimal('latitude', 10, 7)->nullable();
            $table->decimal('longitude', 10, 7)->nullable();
            $table->boolean('is_active')->default(true)->index();
            $table->timestamps();
        });

        Schema::create('packages', function (Blueprint $table) {
            $table->id();
            $table->foreignId('branch_id')->nullable()->constrained('branches')->nullOnDelete();
            $table->string('name', 160);
            $table->unsignedInteger('speed_mbps');
            $table->unsignedInteger('data_cap_gb')->nullable();
            $table->decimal('price', 12, 2)->default(0);
            $table->unsignedInteger('validity_days')->default(30);
            $table->decimal('tax_percent', 5, 2)->default(0);
            $table->decimal('setup_fee', 12, 2)->default(0);
            $table->enum('category', ['domestic', 'business'])->default('domestic')->index();
            $table->string('description', 500)->nullable();
            $table->json('features_json')->nullable();
            $table->boolean('is_active')->default(true)->index();
            $table->timestamps();
        });

        Schema::create('coverage_areas', function (Blueprint $table) {
            $table->id();
            $table->foreignId('branch_id')->constrained('branches')->cascadeOnDelete();
            $table->string('area_name', 160);
            $table->string('city', 120)->index();
            $table->enum('status', ['active', 'planned', 'under_construction'])->default('planned')->index();
            $table->string('estimated_completion', 64)->nullable();
            $table->unsignedInteger('households_covered')->default(0);
            $table->decimal('latitude', 10, 7)->nullable();
            $table->decimal('longitude', 10, 7)->nullable();
        });

        Schema::create('customers', function (Blueprint $table) {
            $table->id();
            $table->foreignId('branch_id')->constrained('branches');
            $table->string('customer_code', 64)->unique();
            $table->string('name', 160);
            $table->string('father_name', 160)->nullable();
            $table->string('email', 160)->unique();
            $table->string('phone', 32)->default('');
            $table->string('cnic', 32)->default('');
            $table->string('city', 120)->nullable();
            $table->string('province', 120)->nullable();
            $table->string('postal_code', 24)->nullable();
            $table->text('address');
            $table->foreignId('area_id')->nullable()->constrained('coverage_areas')->nullOnDelete();
            $table->foreignId('package_id')->constrained('packages');
            $table->enum('connection_type', ['PPPoE', 'Hotspot', 'Static'])->default('PPPoE');
            $table->string('radius_username', 120);
            $table->enum('status', ['active', 'suspended', 'pending', 'terminated'])->default('pending');
            $table->enum('connection_phase', ['requested', 'in_process', 'active'])->default('requested');
            $table->unsignedTinyInteger('billing_day')->default(1);
            $table->date('radius_expiry')->nullable();
            $table->boolean('kyc_verified')->default(false);
            $table->boolean('profile_completed')->default(true);
            $table->longText('avatar_data_url')->nullable();
            $table->longText('cnic_front_data_url')->nullable();
            $table->longText('cnic_back_data_url')->nullable();
            $table->enum('auth_provider', ['local', 'google'])->default('local');
            $table->string('google_uid', 128)->nullable()->index();
            $table->decimal('gps_lat', 10, 7)->nullable();
            $table->decimal('gps_lng', 10, 7)->nullable();
            $table->decimal('gps_accuracy_meters', 8, 2)->nullable();
            $table->string('gps_captured_at', 64)->nullable();
            $table->unsignedBigInteger('created_by_user_id')->nullable();
            $table->string('created_by_name', 160)->nullable();
            $table->string('created_by_role', 64)->nullable();
            $table->enum('approval_state', ['approved', 'pending_approval', 'rejected'])->default('approved');
            $table->unsignedBigInteger('approved_by_user_id')->nullable();
            $table->string('approved_by_name', 160)->nullable();
            $table->string('approved_at', 64)->nullable();
            $table->text('rejection_reason')->nullable();
            $table->timestamps();
        });

        Schema::create('users', function (Blueprint $table) {
            $table->id();
            $table->foreignId('branch_id')->nullable()->constrained('branches')->nullOnDelete();
            $table->foreignId('customer_id')->nullable()->constrained('customers')->nullOnDelete();
            $table->enum('role', ['super-admin', 'branch-manager', 'sales-staff', 'technical-staff', 'maintenance-staff', 'customer'])->index();
            $table->string('name', 160);
            $table->string('email', 160)->unique();
            $table->string('phone', 64)->default('');
            $table->string('password_hash', 255)->nullable();
            $table->boolean('password_configured')->default(false);
            $table->longText('avatar_data_url')->nullable();
            $table->boolean('is_active')->default(true);
            $table->enum('approval_status', ['pending', 'approved', 'rejected'])->default('approved');
            $table->timestamps();
        });

        Schema::create('auth_sessions', function (Blueprint $table) {
            $table->id();
            $table->char('token_hash', 64)->unique();
            $table->foreignId('user_id')->constrained('users')->cascadeOnDelete();
            $table->enum('portal_type', ['super-admin', 'branch', 'customer']);
            $table->unsignedBigInteger('portal_branch_id')->nullable();
            $table->dateTime('expires_at')->index();
            $table->timestamps();
        });

        Schema::create('invoices', function (Blueprint $table) {
            $table->id();
            $table->foreignId('branch_id')->constrained('branches');
            $table->string('invoice_number', 64)->unique();
            $table->foreignId('customer_id')->constrained('customers')->cascadeOnDelete();
            $table->string('billing_month', 16);
            $table->decimal('amount', 12, 2);
            $table->decimal('tax_amount', 12, 2)->default(0);
            $table->decimal('discount_amount', 12, 2)->default(0);
            $table->decimal('total_amount', 12, 2);
            $table->enum('status', ['draft', 'issued', 'paid', 'partially_paid', 'overdue', 'void'])->default('issued')->index();
            $table->date('issue_date');
            $table->date('due_date');
            $table->dateTime('paid_at')->nullable();
            $table->enum('payment_method', ['jazzcash', 'easypaisa', 'bank', 'cash'])->nullable();
            $table->string('transaction_id', 128)->nullable();
        });

        Schema::create('expenses', function (Blueprint $table) {
            $table->id();
            $table->foreignId('branch_id')->constrained('branches');
            $table->enum('category', ['Bandwidth', 'Salaries', 'Equipment', 'Maintenance', 'Office', 'Marketing', 'Other']);
            $table->string('description', 500);
            $table->decimal('amount', 12, 2);
            $table->date('expense_date')->index();
            $table->string('recorded_by_name', 160);
            $table->timestamps();
        });

        Schema::create('inventory_items', function (Blueprint $table) {
            $table->id();
            $table->foreignId('branch_id')->constrained('branches');
            $table->string('item_name', 160);
            $table->string('category', 120);
            $table->integer('quantity')->default(0);
            $table->integer('min_threshold')->default(0);
            $table->decimal('unit_cost', 12, 2)->default(0);
            $table->json('serial_numbers_json')->nullable();
            $table->enum('status', ['in_stock', 'assigned', 'defective', 'returned'])->default('in_stock');
            $table->foreignId('assigned_to_customer_id')->nullable()->constrained('customers')->nullOnDelete();
            $table->timestamp('updated_at')->useCurrent()->useCurrentOnUpdate();
        });

        Schema::create('complaints', function (Blueprint $table) {
            $table->id();
            $table->foreignId('branch_id')->constrained('branches');
            $table->foreignId('customer_id')->constrained('customers')->cascadeOnDelete();
            $table->foreignId('assigned_to_user_id')->nullable()->constrained('users')->nullOnDelete();
            $table->string('subject', 255);
            $table->text('description');
            $table->enum('priority', ['low', 'medium', 'high', 'critical'])->default('medium');
            $table->enum('status', ['open', 'assigned', 'in_progress', 'delayed', 'pending_parts', 'not_cleared', 'cleared', 'resolved', 'closed'])->default('open')->index();
            $table->text('resolution_notes')->nullable();
            $table->text('staff_last_reply')->nullable();
            $table->dateTime('staff_updated_at')->nullable();
            $table->string('staff_updated_by_name', 160)->nullable();
            $table->timestamps();
            $table->dateTime('resolved_at')->nullable();
        });

        Schema::create('complaint_messages', function (Blueprint $table) {
            $table->id();
            $table->foreignId('complaint_id')->constrained('complaints')->cascadeOnDelete();
            $table->enum('sender_type', ['customer', 'staff']);
            $table->unsignedBigInteger('sender_id');
            $table->string('sender_name', 160);
            $table->text('message');
            $table->timestamps();
        });

        Schema::create('ncr_requests', function (Blueprint $table) {
            $table->id();
            $table->string('reference_number', 64)->unique();
            $table->foreignId('branch_id')->nullable()->constrained('branches')->nullOnDelete();
            $table->unsignedBigInteger('customer_id')->nullable();
            $table->string('full_name', 160);
            $table->string('father_name', 160);
            $table->string('cnic', 32);
            $table->string('mobile', 32);
            $table->string('email', 160)->default('');
            $table->enum('service_type', ['residential', 'commercial', 'corporate'])->default('residential');
            $table->string('city', 120);
            $table->string('province', 120);
            $table->string('postal_code', 24)->default('');
            $table->text('address');
            $table->unsignedBigInteger('package_id')->nullable();
            $table->string('package_name', 255);
            $table->enum('payment_method', ['cash', 'bank', 'credit_card', 'easypaisa', 'jazzcash'])->default('cash');
            $table->longText('cnic_front_data_url')->nullable();
            $table->longText('cnic_back_data_url')->nullable();
            $table->boolean('terms_agreed')->default(false);
            $table->boolean('read_terms')->default(false);
            $table->enum('status', ['new', 'assigned', 'in_progress', 'delayed', 'not_cleared', 'cleared', 'completed', 'cancelled'])->default('new')->index();
            $table->foreignId('assigned_to_user_id')->nullable()->constrained('users')->nullOnDelete();
            $table->string('assigned_to_name', 160)->default('');
            $table->text('staff_remarks')->nullable();
            $table->text('internal_notes')->nullable();
            $table->decimal('gps_lat', 10, 7)->nullable();
            $table->decimal('gps_lng', 10, 7)->nullable();
            $table->decimal('gps_accuracy_meters', 8, 2)->nullable();
            $table->string('gps_captured_at', 64)->nullable();
            $table->unsignedBigInteger('submitted_by_user_id')->nullable();
            $table->string('submitted_by_name', 160)->nullable();
            $table->string('submitted_by_role', 64)->nullable();
            $table->enum('approval_state', ['approved', 'pending_approval', 'rejected'])->default('approved');
            $table->json('updates_json')->nullable();
            $table->timestamps();
        });

        Schema::create('sales_leads', function (Blueprint $table) {
            $table->id();
            $table->foreignId('branch_id')->constrained('branches');
            $table->string('name', 160);
            $table->string('phone', 64);
            $table->string('email', 160)->default('');
            $table->text('address')->nullable();
            $table->enum('source', ['walk_in', 'whatsapp', 'referral', 'online'])->default('online');
            $table->enum('status', ['new', 'contacted', 'qualified', 'converted', 'lost'])->default('new');
            $table->unsignedBigInteger('assigned_to_user_id')->nullable();
            $table->text('notes')->nullable();
            $table->unsignedBigInteger('converted_customer_id')->nullable();
            $table->timestamps();
        });

        Schema::create('projects', function (Blueprint $table) {
            $table->id();
            $table->foreignId('branch_id')->constrained('branches');
            $table->string('name', 200);
            $table->text('description')->nullable();
            $table->unsignedBigInteger('coverage_area_id')->nullable();
            $table->date('start_date');
            $table->date('target_completion');
            $table->enum('status', ['planning', 'in_progress', 'on_hold', 'completed'])->default('planning');
            $table->unsignedTinyInteger('progress_percent')->default(0);
            $table->json('tasks_json')->nullable();
        });

        Schema::create('radius_nas_devices', function (Blueprint $table) {
            $table->id();
            $table->foreignId('branch_id')->constrained('branches');
            $table->string('name', 160);
            $table->enum('vendor', ['mikrotik', 'cisco']);
            $table->string('model', 120);
            $table->string('nas_ip', 64);
            $table->unsignedSmallInteger('auth_port')->default(1812);
            $table->unsignedSmallInteger('acct_port')->default(1813);
            $table->unsignedSmallInteger('coa_port')->default(3799);
            $table->enum('rate_limit_mode', ['mikrotik_rate_limit', 'cisco_avpair']);
            $table->string('radius_secret_preview', 32)->default('');
            $table->string('radius_secret_hash', 255)->nullable();
            $table->boolean('secret_configured')->default(false);
            $table->boolean('auto_auth_enabled')->default(true);
            $table->boolean('auto_recharge_enabled')->default(true);
            $table->boolean('disconnect_on_suspend')->default(true);
            $table->boolean('is_active')->default(true);
            $table->dateTime('last_auth_sync_at')->nullable();
            $table->dateTime('last_coa_at')->nullable();
            $table->timestamps();
        });

        Schema::create('audit_logs', function (Blueprint $table) {
            $table->id();
            $table->foreignId('branch_id')->nullable()->constrained('branches')->nullOnDelete();
            $table->string('actor_name', 160);
            $table->string('actor_role', 32);
            $table->string('action', 80);
            $table->string('entity_type', 80);
            $table->string('entity_id', 120);
            $table->text('details')->nullable();
            $table->timestamps();
        });

        Schema::create('site_cms', function (Blueprint $table) {
            $table->unsignedTinyInteger('id')->primary();
            $table->string('version', 32)->default('1.0.0');
            $table->json('cms_json');
            $table->string('updated_by', 160)->default('System');
            $table->timestamps();
        });

        Schema::create('cms_revisions', function (Blueprint $table) {
            $table->id();
            $table->string('version', 32);
            $table->string('release_note', 255);
            $table->json('changed_sections_json')->nullable();
            $table->unsignedInteger('module_count')->default(0);
            $table->string('author_name', 160);
            $table->string('author_role', 32);
            $table->boolean('is_restore_point')->default(false);
            $table->json('snapshot_json');
            $table->timestamps();
        });

        Schema::create('app_settings', function (Blueprint $table) {
            $table->string('setting_key', 120)->primary();
            $table->text('setting_value');
            $table->timestamps();
        });

        Schema::create('package_change_requests', function (Blueprint $table) {
            $table->id();
            $table->foreignId('branch_id')->constrained('branches');
            $table->foreignId('customer_id')->constrained('customers')->cascadeOnDelete();
            $table->unsignedBigInteger('from_package_id');
            $table->string('from_package_name', 160);
            $table->decimal('from_package_price', 12, 2);
            $table->unsignedBigInteger('to_package_id');
            $table->string('to_package_name', 160);
            $table->decimal('to_package_price', 12, 2);
            $table->enum('change_type', ['upgrade', 'downgrade', 'switch'])->default('upgrade');
            $table->integer('days_remaining')->default(0);
            $table->integer('cycle_days')->default(30);
            $table->decimal('prorated_charge', 12, 2)->default(0);
            $table->decimal('credit_amount', 12, 2)->default(0);
            $table->enum('payment_provider', ['easypaisa', 'jazzcash', 'bank'])->default('easypaisa');
            $table->string('account_identifier', 128)->default('');
            $table->enum('gateway_mode', ['live', 'sandbox_awaiting_gateway'])->default('sandbox_awaiting_gateway');
            $table->string('mpin_request_ref', 128)->index();
            $table->enum('status', ['pending_mpin', 'approved', 'rejected', 'credit_applied'])->default('pending_mpin');
            $table->text('status_note')->nullable();
            $table->dateTime('requested_at');
            $table->dateTime('responded_at')->nullable();
        });

        Schema::create('payment_records', function (Blueprint $table) {
            $table->id();
            $table->foreignId('branch_id')->constrained('branches');
            $table->foreignId('customer_id')->constrained('customers')->cascadeOnDelete();
            $table->unsignedBigInteger('invoice_id')->nullable();
            $table->unsignedBigInteger('package_change_id')->nullable();
            $table->enum('purpose', ['invoice_payment', 'package_upgrade', 'package_downgrade_credit', 'manual_adjustment'])->default('invoice_payment');
            $table->decimal('amount', 12, 2);
            $table->string('method', 32);
            $table->string('account_identifier', 128)->nullable();
            $table->string('transaction_ref', 128)->index();
            $table->enum('status', ['pending_mpin', 'completed', 'credited', 'failed'])->default('completed');
            $table->text('notes')->nullable();
            $table->timestamps();
        });

        Schema::create('news_announcements', function (Blueprint $table) {
            $table->id();
            $table->foreignId('branch_id')->nullable()->constrained('branches')->nullOnDelete();
            $table->string('title', 180);
            $table->text('message');
            $table->enum('audience', ['all', 'managers', 'staff', 'customers', 'staff_and_customers'])->default('all');
            $table->enum('severity', ['info', 'update', 'alert', 'maintenance'])->default('info');
            $table->unsignedBigInteger('created_by_user_id');
            $table->string('created_by_name', 160);
            $table->string('created_by_role', 64);
            $table->boolean('is_active')->default(true)->index();
            $table->date('expires_at')->nullable();
            $table->timestamps();
        });

        Schema::create('portal_notifications', function (Blueprint $table) {
            $table->id();
            $table->foreignId('branch_id')->nullable()->constrained('branches')->nullOnDelete();
            $table->unsignedBigInteger('target_user_id')->nullable();
            $table->unsignedBigInteger('target_customer_id')->nullable();
            $table->string('target_role', 48)->default('all');
            $table->string('title', 180);
            $table->text('body');
            $table->string('category', 48)->default('system');
            $table->string('link_view', 64)->nullable();
            $table->json('read_by_json')->nullable();
            $table->timestamps();
        });
    }

    public function down(): void
    {
        foreach ([
            'portal_notifications', 'news_announcements', 'payment_records',
            'package_change_requests', 'app_settings', 'cms_revisions', 'site_cms',
            'audit_logs', 'radius_nas_devices', 'projects', 'sales_leads', 'ncr_requests',
            'complaint_messages', 'complaints', 'inventory_items', 'expenses',
            'invoices', 'auth_sessions', 'users', 'customers',
            'coverage_areas', 'packages', 'branches',
        ] as $table) {
            Schema::dropIfExists($table);
        }
    }
};
