-- NexGen Telecommunication ISP Platform — MySQL 8.0+ / MariaDB 10.6+ Schema
-- Compatible with Hostinger Shared Hosting (phpMyAdmin import or install.php)

SET NAMES utf8mb4;
SET time_zone = '+00:00';
SET FOREIGN_KEY_CHECKS = 0;

CREATE TABLE IF NOT EXISTS `branches` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `name` VARCHAR(160) NOT NULL,
  `code` VARCHAR(32) NOT NULL,
  `prefix` VARCHAR(32) NOT NULL,
  `city` VARCHAR(120) NOT NULL,
  `address` TEXT NOT NULL,
  `phone` VARCHAR(64) NOT NULL,
  `email` VARCHAR(160) NOT NULL,
  `smtp_json` JSON NULL,
  `whatsapp_json` JSON NULL,
  `payment_gateway_json` JSON NULL,
  `social_links_json` JSON NULL,
  `allowed_modules_json` JSON NULL,
  `services_summary` TEXT NULL,
  `invoice_notes` TEXT NULL,
  `bank_accounts_text` TEXT NULL,
  `latitude` DECIMAL(10,7) NULL,
  `longitude` DECIMAL(10,7) NULL,
  `is_active` TINYINT(1) NOT NULL DEFAULT 1,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_branches_code` (`code`),
  KEY `idx_branches_city` (`city`),
  KEY `idx_branches_active` (`is_active`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `packages` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `branch_id` BIGINT UNSIGNED NULL,
  `name` VARCHAR(160) NOT NULL,
  `speed_mbps` INT UNSIGNED NOT NULL,
  `data_cap_gb` INT UNSIGNED NULL,
  `price` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  `validity_days` INT UNSIGNED NOT NULL DEFAULT 30,
  `tax_percent` DECIMAL(5,2) NOT NULL DEFAULT 0.00,
  `setup_fee` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  `category` ENUM('domestic','business') NOT NULL DEFAULT 'domestic',
  `description` VARCHAR(500) NULL,
  `features_json` JSON NULL,
  `is_active` TINYINT(1) NOT NULL DEFAULT 1,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_packages_branch` (`branch_id`),
  KEY `idx_packages_category` (`category`),
  KEY `idx_packages_active` (`is_active`),
  CONSTRAINT `fk_packages_branch` FOREIGN KEY (`branch_id`) REFERENCES `branches` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `coverage_areas` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `branch_id` BIGINT UNSIGNED NOT NULL,
  `area_name` VARCHAR(160) NOT NULL,
  `city` VARCHAR(120) NOT NULL,
  `status` ENUM('active','planned','under_construction') NOT NULL DEFAULT 'planned',
  `estimated_completion` VARCHAR(64) NULL,
  `households_covered` INT UNSIGNED NOT NULL DEFAULT 0,
  `latitude` DECIMAL(10,7) NULL,
  `longitude` DECIMAL(10,7) NULL,
  PRIMARY KEY (`id`),
  KEY `idx_coverage_city` (`city`),
  KEY `idx_coverage_branch` (`branch_id`),
  KEY `idx_coverage_status` (`status`),
  CONSTRAINT `fk_coverage_branch` FOREIGN KEY (`branch_id`) REFERENCES `branches` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `customers` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `branch_id` BIGINT UNSIGNED NOT NULL,
  `customer_code` VARCHAR(64) NOT NULL,
  `name` VARCHAR(160) NOT NULL,
  `father_name` VARCHAR(160) NULL,
  `email` VARCHAR(160) NOT NULL,
  `phone` VARCHAR(32) NOT NULL DEFAULT '',
  `cnic` VARCHAR(32) NOT NULL DEFAULT '',
  `city` VARCHAR(120) NULL,
  `province` VARCHAR(120) NULL,
  `postal_code` VARCHAR(24) NULL,
  `address` TEXT NOT NULL,
  `area_id` BIGINT UNSIGNED NULL,
  `package_id` BIGINT UNSIGNED NOT NULL,
  `connection_type` ENUM('PPPoE','Hotspot','Static') NOT NULL DEFAULT 'PPPoE',
  `radius_username` VARCHAR(120) NOT NULL,
  `status` ENUM('active','suspended','pending','terminated') NOT NULL DEFAULT 'pending',
  `connection_phase` ENUM('requested','in_process','active') NOT NULL DEFAULT 'requested',
  `billing_day` TINYINT UNSIGNED NOT NULL DEFAULT 1,
  `radius_expiry` DATE NULL,
  `kyc_verified` TINYINT(1) NOT NULL DEFAULT 0,
  `profile_completed` TINYINT(1) NOT NULL DEFAULT 1,
  `avatar_data_url` LONGTEXT NULL,
  `cnic_front_data_url` LONGTEXT NULL,
  `cnic_back_data_url` LONGTEXT NULL,
  `auth_provider` ENUM('local','google') NOT NULL DEFAULT 'local',
  `google_uid` VARCHAR(128) NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_customers_code` (`customer_code`),
  UNIQUE KEY `uk_customers_email` (`email`),
  KEY `idx_customers_branch` (`branch_id`),
  KEY `idx_customers_area` (`area_id`),
  KEY `idx_customers_package` (`package_id`),
  KEY `idx_customers_google_uid` (`google_uid`),
  CONSTRAINT `fk_customers_branch` FOREIGN KEY (`branch_id`) REFERENCES `branches` (`id`),
  CONSTRAINT `fk_customers_area` FOREIGN KEY (`area_id`) REFERENCES `coverage_areas` (`id`) ON DELETE SET NULL,
  CONSTRAINT `fk_customers_package` FOREIGN KEY (`package_id`) REFERENCES `packages` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `users` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `branch_id` BIGINT UNSIGNED NULL,
  `customer_id` BIGINT UNSIGNED NULL,
  `role` ENUM('super-admin','branch-manager','sales-staff','technical-staff','maintenance-staff','customer') NOT NULL,
  `name` VARCHAR(160) NOT NULL,
  `email` VARCHAR(160) NOT NULL,
  `phone` VARCHAR(64) NOT NULL DEFAULT '',
  `password_hash` VARCHAR(255) NULL,
  `password_configured` TINYINT(1) NOT NULL DEFAULT 0,
  `avatar_data_url` LONGTEXT NULL,
  `is_active` TINYINT(1) NOT NULL DEFAULT 1,
  `approval_status` ENUM('pending','approved','rejected') NOT NULL DEFAULT 'approved',
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_users_email` (`email`),
  KEY `idx_users_branch` (`branch_id`),
  KEY `idx_users_role` (`role`),
  KEY `idx_users_customer` (`customer_id`),
  CONSTRAINT `fk_users_branch` FOREIGN KEY (`branch_id`) REFERENCES `branches` (`id`) ON DELETE SET NULL,
  CONSTRAINT `fk_users_customer` FOREIGN KEY (`customer_id`) REFERENCES `customers` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `auth_sessions` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `token_hash` CHAR(64) NOT NULL,
  `user_id` BIGINT UNSIGNED NOT NULL,
  `portal_type` ENUM('super-admin','branch','customer') NOT NULL,
  `portal_branch_id` BIGINT UNSIGNED NULL,
  `expires_at` DATETIME NOT NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_sessions_token` (`token_hash`),
  KEY `idx_sessions_user` (`user_id`),
  KEY `idx_sessions_expires` (`expires_at`),
  CONSTRAINT `fk_sessions_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `invoices` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `branch_id` BIGINT UNSIGNED NOT NULL,
  `invoice_number` VARCHAR(64) NOT NULL,
  `customer_id` BIGINT UNSIGNED NOT NULL,
  `billing_month` VARCHAR(16) NOT NULL,
  `amount` DECIMAL(12,2) NOT NULL,
  `tax_amount` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  `discount_amount` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  `total_amount` DECIMAL(12,2) NOT NULL,
  `status` ENUM('draft','issued','paid','partially_paid','overdue','void') NOT NULL DEFAULT 'issued',
  `issue_date` DATE NOT NULL,
  `due_date` DATE NOT NULL,
  `paid_at` DATETIME NULL,
  `payment_method` ENUM('jazzcash','easypaisa','bank','cash') NULL,
  `transaction_id` VARCHAR(128) NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_invoices_number` (`invoice_number`),
  KEY `idx_invoices_branch` (`branch_id`),
  KEY `idx_invoices_customer` (`customer_id`),
  KEY `idx_invoices_status` (`status`),
  CONSTRAINT `fk_invoices_branch` FOREIGN KEY (`branch_id`) REFERENCES `branches` (`id`),
  CONSTRAINT `fk_invoices_customer` FOREIGN KEY (`customer_id`) REFERENCES `customers` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `expenses` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `branch_id` BIGINT UNSIGNED NOT NULL,
  `category` ENUM('Bandwidth','Salaries','Equipment','Maintenance','Office','Marketing','Other') NOT NULL,
  `description` VARCHAR(500) NOT NULL,
  `amount` DECIMAL(12,2) NOT NULL,
  `expense_date` DATE NOT NULL,
  `recorded_by_name` VARCHAR(160) NOT NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_expenses_branch` (`branch_id`),
  KEY `idx_expenses_date` (`expense_date`),
  CONSTRAINT `fk_expenses_branch` FOREIGN KEY (`branch_id`) REFERENCES `branches` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `inventory_items` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `branch_id` BIGINT UNSIGNED NOT NULL,
  `item_name` VARCHAR(160) NOT NULL,
  `category` VARCHAR(120) NOT NULL,
  `quantity` INT NOT NULL DEFAULT 0,
  `min_threshold` INT NOT NULL DEFAULT 0,
  `unit_cost` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  `serial_numbers_json` JSON NULL,
  `status` ENUM('in_stock','assigned','defective','returned') NOT NULL DEFAULT 'in_stock',
  `assigned_to_customer_id` BIGINT UNSIGNED NULL,
  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_inventory_branch` (`branch_id`),
  CONSTRAINT `fk_inventory_branch` FOREIGN KEY (`branch_id`) REFERENCES `branches` (`id`),
  CONSTRAINT `fk_inventory_customer` FOREIGN KEY (`assigned_to_customer_id`) REFERENCES `customers` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `complaints` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `branch_id` BIGINT UNSIGNED NOT NULL,
  `customer_id` BIGINT UNSIGNED NOT NULL,
  `assigned_to_user_id` BIGINT UNSIGNED NULL,
  `subject` VARCHAR(255) NOT NULL,
  `description` TEXT NOT NULL,
  `priority` ENUM('low','medium','high','critical') NOT NULL DEFAULT 'medium',
  `status` ENUM('open','assigned','in_progress','delayed','pending_parts','not_cleared','cleared','resolved','closed') NOT NULL DEFAULT 'open',
  `resolution_notes` TEXT NULL,
  `staff_last_reply` TEXT NULL,
  `staff_updated_at` DATETIME NULL,
  `staff_updated_by_name` VARCHAR(160) NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `resolved_at` DATETIME NULL,
  PRIMARY KEY (`id`),
  KEY `idx_complaints_branch` (`branch_id`),
  KEY `idx_complaints_customer` (`customer_id`),
  KEY `idx_complaints_assigned` (`assigned_to_user_id`),
  KEY `idx_complaints_status` (`status`),
  CONSTRAINT `fk_complaints_branch` FOREIGN KEY (`branch_id`) REFERENCES `branches` (`id`),
  CONSTRAINT `fk_complaints_customer` FOREIGN KEY (`customer_id`) REFERENCES `customers` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_complaints_assignee` FOREIGN KEY (`assigned_to_user_id`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `complaint_messages` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `complaint_id` BIGINT UNSIGNED NOT NULL,
  `sender_type` ENUM('customer','staff') NOT NULL,
  `sender_id` BIGINT UNSIGNED NOT NULL,
  `sender_name` VARCHAR(160) NOT NULL,
  `message` TEXT NOT NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_cm_complaint` (`complaint_id`),
  CONSTRAINT `fk_cm_complaint` FOREIGN KEY (`complaint_id`) REFERENCES `complaints` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `ncr_requests` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `reference_number` VARCHAR(64) NOT NULL,
  `branch_id` BIGINT UNSIGNED NULL,
  `customer_id` BIGINT UNSIGNED NULL,
  `full_name` VARCHAR(160) NOT NULL,
  `father_name` VARCHAR(160) NOT NULL,
  `cnic` VARCHAR(32) NOT NULL,
  `mobile` VARCHAR(32) NOT NULL,
  `email` VARCHAR(160) NOT NULL DEFAULT '',
  `service_type` ENUM('residential','commercial','corporate') NOT NULL DEFAULT 'residential',
  `city` VARCHAR(120) NOT NULL,
  `province` VARCHAR(120) NOT NULL,
  `postal_code` VARCHAR(24) NOT NULL DEFAULT '',
  `address` TEXT NOT NULL,
  `package_id` BIGINT UNSIGNED NULL,
  `package_name` VARCHAR(255) NOT NULL,
  `payment_method` ENUM('cash','bank','credit_card','easypaisa','jazzcash') NOT NULL DEFAULT 'cash',
  `cnic_front_data_url` LONGTEXT NULL,
  `cnic_back_data_url` LONGTEXT NULL,
  `terms_agreed` TINYINT(1) NOT NULL DEFAULT 0,
  `read_terms` TINYINT(1) NOT NULL DEFAULT 0,
  `status` ENUM('new','assigned','in_progress','delayed','not_cleared','cleared','completed','cancelled') NOT NULL DEFAULT 'new',
  `assigned_to_user_id` BIGINT UNSIGNED NULL,
  `assigned_to_name` VARCHAR(160) NOT NULL DEFAULT '',
  `staff_remarks` TEXT NULL,
  `internal_notes` TEXT NULL,
  `updates_json` JSON NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_ncr_ref` (`reference_number`),
  KEY `idx_ncr_branch` (`branch_id`),
  KEY `idx_ncr_status` (`status`),
  KEY `idx_ncr_assigned` (`assigned_to_user_id`),
  CONSTRAINT `fk_ncr_branch` FOREIGN KEY (`branch_id`) REFERENCES `branches` (`id`) ON DELETE SET NULL,
  CONSTRAINT `fk_ncr_assignee` FOREIGN KEY (`assigned_to_user_id`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `sales_leads` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `branch_id` BIGINT UNSIGNED NOT NULL,
  `name` VARCHAR(160) NOT NULL,
  `phone` VARCHAR(64) NOT NULL,
  `email` VARCHAR(160) NOT NULL DEFAULT '',
  `address` TEXT NULL,
  `source` ENUM('walk_in','whatsapp','referral','online') NOT NULL DEFAULT 'online',
  `status` ENUM('new','contacted','qualified','converted','lost') NOT NULL DEFAULT 'new',
  `assigned_to_user_id` BIGINT UNSIGNED NULL,
  `notes` TEXT NULL,
  `converted_customer_id` BIGINT UNSIGNED NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_leads_branch` (`branch_id`),
  CONSTRAINT `fk_leads_branch` FOREIGN KEY (`branch_id`) REFERENCES `branches` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `projects` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `branch_id` BIGINT UNSIGNED NOT NULL,
  `name` VARCHAR(200) NOT NULL,
  `description` TEXT NULL,
  `coverage_area_id` BIGINT UNSIGNED NULL,
  `start_date` DATE NOT NULL,
  `target_completion` DATE NOT NULL,
  `status` ENUM('planning','in_progress','on_hold','completed') NOT NULL DEFAULT 'planning',
  `progress_percent` TINYINT UNSIGNED NOT NULL DEFAULT 0,
  `tasks_json` JSON NULL,
  PRIMARY KEY (`id`),
  KEY `idx_projects_branch` (`branch_id`),
  CONSTRAINT `fk_projects_branch` FOREIGN KEY (`branch_id`) REFERENCES `branches` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `whatsapp_logs` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `branch_id` BIGINT UNSIGNED NOT NULL,
  `customer_id` BIGINT UNSIGNED NULL,
  `direction` ENUM('outbound','inbound') NOT NULL,
  `phone_number` VARCHAR(64) NOT NULL,
  `message_type` ENUM('invoice','welcome','suspension','complaint_update','chat') NOT NULL,
  `content` TEXT NOT NULL,
  `meta_message_id` VARCHAR(160) NULL,
  `status` ENUM('sent','delivered','read','queued','failed') NOT NULL DEFAULT 'queued',
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_wa_branch` (`branch_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `email_logs` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `branch_id` BIGINT UNSIGNED NOT NULL,
  `customer_id` BIGINT UNSIGNED NULL,
  `to_email` VARCHAR(160) NOT NULL,
  `from_address` VARCHAR(160) NOT NULL,
  `subject` VARCHAR(255) NOT NULL,
  `template` VARCHAR(80) NOT NULL,
  `status` ENUM('sent','queued','failed') NOT NULL DEFAULT 'queued',
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_email_branch` (`branch_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `radius_sessions` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `customer_id` BIGINT UNSIGNED NOT NULL,
  `branch_id` BIGINT UNSIGNED NOT NULL,
  `username` VARCHAR(120) NOT NULL,
  `session_start` DATETIME NOT NULL,
  `session_end` DATETIME NULL,
  `bytes_in_gb` DECIMAL(12,3) NOT NULL DEFAULT 0.000,
  `bytes_out_gb` DECIMAL(12,3) NOT NULL DEFAULT 0.000,
  `nas_ip` VARCHAR(64) NOT NULL,
  `status` ENUM('active','closed') NOT NULL DEFAULT 'active',
  PRIMARY KEY (`id`),
  KEY `idx_rs_branch` (`branch_id`),
  KEY `idx_rs_customer` (`customer_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `radius_nas_devices` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `branch_id` BIGINT UNSIGNED NOT NULL,
  `name` VARCHAR(160) NOT NULL,
  `vendor` ENUM('mikrotik','cisco') NOT NULL,
  `model` VARCHAR(120) NOT NULL,
  `nas_ip` VARCHAR(64) NOT NULL,
  `auth_port` SMALLINT UNSIGNED NOT NULL DEFAULT 1812,
  `acct_port` SMALLINT UNSIGNED NOT NULL DEFAULT 1813,
  `coa_port` SMALLINT UNSIGNED NOT NULL DEFAULT 3799,
  `rate_limit_mode` ENUM('mikrotik_rate_limit','cisco_avpair') NOT NULL,
  `radius_secret_preview` VARCHAR(32) NOT NULL DEFAULT '',
  `radius_secret_hash` VARCHAR(255) NULL,
  `secret_configured` TINYINT(1) NOT NULL DEFAULT 0,
  `auto_auth_enabled` TINYINT(1) NOT NULL DEFAULT 1,
  `auto_recharge_enabled` TINYINT(1) NOT NULL DEFAULT 1,
  `disconnect_on_suspend` TINYINT(1) NOT NULL DEFAULT 1,
  `is_active` TINYINT(1) NOT NULL DEFAULT 1,
  `last_auth_sync_at` DATETIME NULL,
  `last_coa_at` DATETIME NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_nas_branch` (`branch_id`),
  CONSTRAINT `fk_nas_branch` FOREIGN KEY (`branch_id`) REFERENCES `branches` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `api_keys` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `branch_id` BIGINT UNSIGNED NULL,
  `name` VARCHAR(160) NOT NULL,
  `key_preview` VARCHAR(32) NOT NULL,
  `key_hash` CHAR(64) NOT NULL,
  `permissions_json` JSON NULL,
  `is_active` TINYINT(1) NOT NULL DEFAULT 1,
  `last_used_at` DATETIME NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_api_key_hash` (`key_hash`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `audit_logs` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `branch_id` BIGINT UNSIGNED NULL,
  `actor_name` VARCHAR(160) NOT NULL,
  `actor_role` VARCHAR(32) NOT NULL,
  `action` VARCHAR(80) NOT NULL,
  `entity_type` VARCHAR(80) NOT NULL,
  `entity_id` VARCHAR(120) NOT NULL,
  `details` TEXT NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_audit_branch` (`branch_id`),
  KEY `idx_audit_created` (`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `site_cms` (
  `id` TINYINT UNSIGNED NOT NULL,
  `version` VARCHAR(32) NOT NULL DEFAULT '1.0.0',
  `cms_json` JSON NOT NULL,
  `updated_by` VARCHAR(160) NOT NULL DEFAULT 'System',
  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `cms_revisions` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `version` VARCHAR(32) NOT NULL,
  `release_note` VARCHAR(255) NOT NULL,
  `changed_sections_json` JSON NULL,
  `module_count` INT UNSIGNED NOT NULL DEFAULT 0,
  `author_name` VARCHAR(160) NOT NULL,
  `author_role` VARCHAR(32) NOT NULL,
  `is_restore_point` TINYINT(1) NOT NULL DEFAULT 0,
  `snapshot_json` JSON NOT NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_cms_rev_created` (`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `app_settings` (
  `setting_key` VARCHAR(120) NOT NULL,
  `setting_value` TEXT NOT NULL,
  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`setting_key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `package_change_requests` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `branch_id` BIGINT UNSIGNED NOT NULL,
  `customer_id` BIGINT UNSIGNED NOT NULL,
  `from_package_id` BIGINT UNSIGNED NOT NULL,
  `from_package_name` VARCHAR(200) NOT NULL,
  `from_package_price` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  `to_package_id` BIGINT UNSIGNED NOT NULL,
  `to_package_name` VARCHAR(200) NOT NULL,
  `to_package_price` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  `change_type` ENUM('upgrade','downgrade','lateral') NOT NULL DEFAULT 'upgrade',
  `days_remaining` INT UNSIGNED NOT NULL DEFAULT 30,
  `cycle_days` INT UNSIGNED NOT NULL DEFAULT 30,
  `prorated_charge` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  `credit_amount` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  `payment_provider` ENUM('easypaisa','jazzcash','bank') NOT NULL DEFAULT 'easypaisa',
  `account_identifier` VARCHAR(120) NOT NULL DEFAULT '',
  `gateway_mode` ENUM('live','sandbox_awaiting_gateway') NOT NULL DEFAULT 'sandbox_awaiting_gateway',
  `mpin_request_ref` VARCHAR(120) NOT NULL,
  `status` ENUM('pending_mpin','approved','rejected','expired','credit_applied') NOT NULL DEFAULT 'pending_mpin',
  `status_note` TEXT NULL,
  `requested_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `responded_at` DATETIME NULL,
  PRIMARY KEY (`id`),
  KEY `idx_pcr_branch` (`branch_id`),
  KEY `idx_pcr_customer` (`customer_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `payment_records` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `branch_id` BIGINT UNSIGNED NOT NULL,
  `customer_id` BIGINT UNSIGNED NOT NULL,
  `invoice_id` BIGINT UNSIGNED NULL,
  `invoice_number` VARCHAR(80) NULL,
  `package_change_id` BIGINT UNSIGNED NULL,
  `purpose` ENUM('invoice','package_upgrade','package_downgrade_credit','manual') NOT NULL DEFAULT 'invoice',
  `amount` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  `method` VARCHAR(32) NOT NULL DEFAULT 'easypaisa',
  `account_identifier` VARCHAR(120) NULL,
  `transaction_ref` VARCHAR(120) NOT NULL,
  `status` ENUM('completed','pending_mpin','failed','credited') NOT NULL DEFAULT 'completed',
  `notes` TEXT NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_pay_branch` (`branch_id`),
  KEY `idx_pay_customer` (`customer_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `news_announcements` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `branch_id` BIGINT UNSIGNED NULL,
  `title` VARCHAR(160) NOT NULL,
  `message` TEXT NOT NULL,
  `audience` ENUM('all','managers','staff','customers','staff_and_customers') NOT NULL DEFAULT 'all',
  `severity` ENUM('info','update','alert','maintenance') NOT NULL DEFAULT 'info',
  `created_by_user_id` BIGINT UNSIGNED NOT NULL,
  `created_by_name` VARCHAR(160) NOT NULL,
  `created_by_role` VARCHAR(40) NOT NULL,
  `is_active` TINYINT(1) NOT NULL DEFAULT 1,
  `expires_at` DATETIME NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_news_branch` (`branch_id`),
  KEY `idx_news_audience` (`audience`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `portal_notifications` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `branch_id` BIGINT UNSIGNED NULL,
  `target_user_id` BIGINT UNSIGNED NULL,
  `target_customer_id` BIGINT UNSIGNED NULL,
  `target_role` ENUM('all','super-admin','branch-manager','staff','customer') NOT NULL DEFAULT 'all',
  `title` VARCHAR(160) NOT NULL,
  `body` TEXT NOT NULL,
  `category` VARCHAR(32) NOT NULL DEFAULT 'system',
  `link_view` VARCHAR(64) NULL,
  `read_by_json` JSON NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_notif_branch` (`branch_id`),
  KEY `idx_notif_role` (`target_role`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `job_postings` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `branch_id` BIGINT UNSIGNED NULL,
  `slug` VARCHAR(140) NOT NULL,
  `title` VARCHAR(160) NOT NULL,
  `department` VARCHAR(80) NOT NULL DEFAULT 'Operations',
  `location` VARCHAR(120) NOT NULL,
  `employment_type` ENUM('full-time','part-time','contract','internship') NOT NULL DEFAULT 'full-time',
  `salary_range` VARCHAR(80) NOT NULL DEFAULT '',
  `description` TEXT NOT NULL,
  `requirements` TEXT NOT NULL,
  `last_date` DATE NOT NULL,
  `status` ENUM('draft','published','closed') NOT NULL DEFAULT 'published',
  `notify_email` VARCHAR(160) NOT NULL DEFAULT 'hr@nexgentele.com',
  `created_by_user_id` BIGINT UNSIGNED NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uniq_job_slug` (`slug`),
  KEY `idx_job_branch` (`branch_id`),
  KEY `idx_job_status_date` (`status`, `last_date`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `job_applications` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `job_id` BIGINT UNSIGNED NOT NULL,
  `job_title` VARCHAR(160) NOT NULL,
  `job_slug` VARCHAR(140) NOT NULL,
  `branch_id` BIGINT UNSIGNED NULL,
  `full_name` VARCHAR(140) NOT NULL,
  `father_name` VARCHAR(140) NOT NULL DEFAULT '',
  `email` VARCHAR(160) NOT NULL,
  `phone` VARCHAR(40) NOT NULL,
  `cnic` VARCHAR(25) NOT NULL DEFAULT '',
  `city` VARCHAR(80) NOT NULL,
  `address` VARCHAR(300) NOT NULL DEFAULT '',
  `expected_salary` VARCHAR(60) NOT NULL DEFAULT '',
  `cover_letter` TEXT NOT NULL,
  `education_json` JSON NOT NULL,
  `experience_json` JSON NOT NULL,
  `cv_file_name` VARCHAR(140) NOT NULL,
  `cv_mime_type` VARCHAR(120) NOT NULL,
  `cv_data_url` LONGTEXT NOT NULL,
  `status` ENUM('new','shortlisted','interview','offered','hired','rejected') NOT NULL DEFAULT 'new',
  `hr_notes` TEXT NOT NULL,
  `applied_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_app_job` (`job_id`),
  KEY `idx_app_branch` (`branch_id`),
  KEY `idx_app_status` (`status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `blog_posts` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `branch_id` BIGINT UNSIGNED NULL,
  `slug` VARCHAR(160) NOT NULL,
  `title` VARCHAR(180) NOT NULL,
  `category` VARCHAR(80) NOT NULL DEFAULT 'Network Updates',
  `excerpt` VARCHAR(320) NOT NULL DEFAULT '',
  `content` LONGTEXT NOT NULL,
  `cover_image_url` VARCHAR(500) NOT NULL DEFAULT '',
  `author_user_id` BIGINT UNSIGNED NULL,
  `author_name` VARCHAR(140) NOT NULL DEFAULT 'NexGen Editorial',
  `status` ENUM('draft','published') NOT NULL DEFAULT 'published',
  `is_alert_banner` TINYINT(1) NOT NULL DEFAULT 0,
  `alert_severity` ENUM('info','update','alert','maintenance') NOT NULL DEFAULT 'update',
  `published_at` DATETIME NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uniq_blog_slug` (`slug`),
  KEY `idx_blog_branch` (`branch_id`),
  KEY `idx_blog_status_alert` (`status`, `is_alert_banner`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

SET FOREIGN_KEY_CHECKS = 1;
