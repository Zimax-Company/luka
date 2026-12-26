-- CreateEnum
CREATE TYPE "AccountType" AS ENUM ('PERSONAL', 'BUSINESS', 'SAVINGS', 'CHECKING', 'CREDIT', 'INVESTMENT');

-- CreateEnum
CREATE TYPE "AccountMode" AS ENUM ('PERSONAL', 'BUSINESS');

-- CreateEnum
CREATE TYPE "CategoryType" AS ENUM ('INCOME', 'EXPENSE');

-- CreateEnum
CREATE TYPE "UserRole" AS ENUM ('ADMIN', 'EDITOR', 'VIEWER');

-- CreateTable
CREATE TABLE "users" (
    "id" TEXT NOT NULL,
    "email" VARCHAR(255) NOT NULL,
    "name" VARCHAR(255) NOT NULL,
    "password" VARCHAR(255) NOT NULL,
    "role" "UserRole" NOT NULL DEFAULT 'ADMIN',
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "admin_id" TEXT,
    "customer_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customers" (
    "id" TEXT NOT NULL,
    "name" VARCHAR(255) NOT NULL,
    "root_email" VARCHAR(255) NOT NULL,
    "plan" VARCHAR(50) NOT NULL DEFAULT 'FREE',
    "status" VARCHAR(50) NOT NULL DEFAULT 'ACTIVE',
    "onboarding_dismissed" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "customers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "subscription_events" (
    "id" TEXT NOT NULL,
    "customer_id" TEXT NOT NULL,
    "plan" VARCHAR(50) NOT NULL,
    "type" VARCHAR(50) NOT NULL,
    "amount" DECIMAL(10,2),
    "currency" VARCHAR(3),
    "note" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "subscription_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_logs" (
    "id" TEXT NOT NULL,
    "customer_id" TEXT,
    "actor_id" TEXT,
    "actor_email" VARCHAR(255) NOT NULL,
    "action" VARCHAR(20) NOT NULL,
    "resource" VARCHAR(50) NOT NULL,
    "resource_id" TEXT,
    "summary" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "accounts" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "customer_id" TEXT,
    "handle" VARCHAR(64),
    "mode" "AccountMode" NOT NULL DEFAULT 'PERSONAL',
    "name" VARCHAR(255) NOT NULL,
    "description" TEXT,
    "type" "AccountType" NOT NULL DEFAULT 'PERSONAL',
    "currency" VARCHAR(3) NOT NULL DEFAULT 'NGN',
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "account_access" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "account_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "account_access_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notifications" (
    "id" TEXT NOT NULL,
    "customer_id" TEXT,
    "recipient_id" TEXT NOT NULL,
    "actor_id" TEXT,
    "actor_name" VARCHAR(255) NOT NULL,
    "action" VARCHAR(20) NOT NULL,
    "resource" VARCHAR(50) NOT NULL,
    "resource_id" TEXT,
    "account_id" TEXT,
    "account_name" VARCHAR(255),
    "summary" TEXT,
    "read_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "categories" (
    "id" TEXT NOT NULL,
    "account_id" TEXT NOT NULL,
    "name" VARCHAR(255) NOT NULL,
    "type" "CategoryType" NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "entries" (
    "id" TEXT NOT NULL,
    "account_id" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "note" TEXT NOT NULL,
    "category_id" TEXT NOT NULL,
    "amount" DECIMAL(10,2) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "transfers" (
    "id" TEXT NOT NULL,
    "from_account_id" TEXT NOT NULL,
    "to_account_id" TEXT NOT NULL,
    "from_entry_id" TEXT,
    "to_entry_id" TEXT,
    "amount" DECIMAL(10,2) NOT NULL,
    "note" TEXT,
    "date" DATE NOT NULL,
    "status" VARCHAR(20) NOT NULL DEFAULT 'PENDING',
    "sender_id" TEXT,
    "sender_name" VARCHAR(255) NOT NULL,
    "from_account_name" VARCHAR(255),
    "to_handle" VARCHAR(64),
    "decided_by_id" TEXT,
    "decided_by_name" VARCHAR(255),
    "decided_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "transfers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "recurring_templates" (
    "id" TEXT NOT NULL,
    "customer_id" TEXT,
    "account_id" TEXT NOT NULL,
    "category_id" TEXT NOT NULL,
    "type" "CategoryType" NOT NULL,
    "amount" DECIMAL(10,2),
    "note" TEXT,
    "cadence" VARCHAR(20) NOT NULL,
    "day_of_month" INTEGER,
    "day_of_week" INTEGER,
    "auto_post" BOOLEAN NOT NULL DEFAULT false,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "next_run_on" DATE NOT NULL,
    "last_run_on" DATE,
    "created_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "recurring_templates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "draft_entries" (
    "id" TEXT NOT NULL,
    "customer_id" TEXT,
    "account_id" TEXT NOT NULL,
    "category_id" TEXT,
    "suggested_conf" DOUBLE PRECISION,
    "type" "CategoryType" NOT NULL,
    "amount" DECIMAL(10,2),
    "note" TEXT,
    "date" DATE NOT NULL,
    "source" VARCHAR(20) NOT NULL,
    "status" VARCHAR(20) NOT NULL DEFAULT 'PENDING',
    "fingerprint" VARCHAR(64) NOT NULL,
    "template_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "draft_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "orders" (
    "id" TEXT NOT NULL,
    "account_id" TEXT NOT NULL,
    "customer_id" TEXT,
    "reference" VARCHAR(64),
    "customer_name" VARCHAR(255),
    "date" DATE NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "status" VARCHAR(20) NOT NULL DEFAULT 'PAID',
    "note" TEXT,
    "created_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "costs" (
    "id" TEXT NOT NULL,
    "account_id" TEXT NOT NULL,
    "customer_id" TEXT,
    "category_id" TEXT,
    "category" VARCHAR(255),
    "note" TEXT,
    "date" DATE NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "created_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "costs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "backoffice_users" (
    "id" TEXT NOT NULL,
    "email" VARCHAR(255) NOT NULL,
    "name" VARCHAR(255) NOT NULL,
    "password" VARCHAR(255) NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "backoffice_users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reminder_log" (
    "date" DATE NOT NULL,
    "sent_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "reminder_log_pkey" PRIMARY KEY ("date")
);

-- CreateTable
CREATE TABLE "device_tokens" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "token" VARCHAR(512) NOT NULL,
    "platform" VARCHAR(20) NOT NULL DEFAULT 'android',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "device_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "category_items" (
    "id" TEXT NOT NULL,
    "category_id" TEXT NOT NULL,
    "name" VARCHAR(255) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "category_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "entry_items" (
    "id" TEXT NOT NULL,
    "entry_id" TEXT NOT NULL,
    "category_item_id" TEXT,
    "name" VARCHAR(255) NOT NULL,
    "amount" DECIMAL(10,2) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "entry_items_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE INDEX "idx_users_email" ON "users"("email");

-- CreateIndex
CREATE INDEX "idx_users_role" ON "users"("role");

-- CreateIndex
CREATE INDEX "idx_users_admin_id" ON "users"("admin_id");

-- CreateIndex
CREATE INDEX "idx_users_customer_id" ON "users"("customer_id");

-- CreateIndex
CREATE INDEX "idx_users_active" ON "users"("is_active");

-- CreateIndex
CREATE INDEX "idx_customers_root_email" ON "customers"("root_email");

-- CreateIndex
CREATE INDEX "idx_subevents_customer" ON "subscription_events"("customer_id");

-- CreateIndex
CREATE INDEX "idx_subevents_created" ON "subscription_events"("created_at");

-- CreateIndex
CREATE INDEX "idx_audit_customer" ON "audit_logs"("customer_id");

-- CreateIndex
CREATE INDEX "idx_audit_created" ON "audit_logs"("created_at");

-- CreateIndex
CREATE UNIQUE INDEX "accounts_handle_key" ON "accounts"("handle");

-- CreateIndex
CREATE INDEX "idx_accounts_user_id" ON "accounts"("user_id");

-- CreateIndex
CREATE INDEX "idx_accounts_customer_id" ON "accounts"("customer_id");

-- CreateIndex
CREATE INDEX "idx_accounts_type" ON "accounts"("type");

-- CreateIndex
CREATE INDEX "idx_accounts_active" ON "accounts"("is_active");

-- CreateIndex
CREATE INDEX "idx_accounts_created_at" ON "accounts"("created_at");

-- CreateIndex
CREATE INDEX "idx_access_user" ON "account_access"("user_id");

-- CreateIndex
CREATE INDEX "idx_access_account" ON "account_access"("account_id");

-- CreateIndex
CREATE UNIQUE INDEX "account_access_user_id_account_id_key" ON "account_access"("user_id", "account_id");

-- CreateIndex
CREATE INDEX "idx_notif_recipient" ON "notifications"("recipient_id", "read_at");

-- CreateIndex
CREATE INDEX "idx_notif_customer" ON "notifications"("customer_id");

-- CreateIndex
CREATE INDEX "idx_notif_created" ON "notifications"("created_at");

-- CreateIndex
CREATE INDEX "idx_categories_account_id" ON "categories"("account_id");

-- CreateIndex
CREATE INDEX "idx_categories_type" ON "categories"("type");

-- CreateIndex
CREATE INDEX "idx_categories_name" ON "categories"("name");

-- CreateIndex
CREATE INDEX "idx_categories_created_at" ON "categories"("created_at");

-- CreateIndex
CREATE UNIQUE INDEX "categories_account_id_name_type_key" ON "categories"("account_id", "name", "type");

-- CreateIndex
CREATE INDEX "idx_transactions_account_id" ON "entries"("account_id");

-- CreateIndex
CREATE INDEX "idx_entries_date" ON "entries"("date");

-- CreateIndex
CREATE INDEX "idx_entries_category" ON "entries"("category_id");

-- CreateIndex
CREATE INDEX "idx_entries_amount" ON "entries"("amount");

-- CreateIndex
CREATE INDEX "idx_entries_created_at" ON "entries"("created_at");

-- CreateIndex
CREATE INDEX "idx_transfer_to_status" ON "transfers"("to_account_id", "status");

-- CreateIndex
CREATE INDEX "idx_transfer_from" ON "transfers"("from_account_id");

-- CreateIndex
CREATE INDEX "idx_transfer_created" ON "transfers"("created_at");

-- CreateIndex
CREATE INDEX "idx_recurring_due" ON "recurring_templates"("active", "next_run_on");

-- CreateIndex
CREATE INDEX "idx_recurring_account" ON "recurring_templates"("account_id");

-- CreateIndex
CREATE INDEX "idx_recurring_customer" ON "recurring_templates"("customer_id");

-- CreateIndex
CREATE INDEX "idx_draft_customer_status" ON "draft_entries"("customer_id", "status");

-- CreateIndex
CREATE INDEX "idx_draft_account_status" ON "draft_entries"("account_id", "status");

-- CreateIndex
CREATE INDEX "idx_draft_fingerprint" ON "draft_entries"("fingerprint");

-- CreateIndex
CREATE INDEX "idx_order_account_date" ON "orders"("account_id", "date");

-- CreateIndex
CREATE INDEX "idx_order_account_status" ON "orders"("account_id", "status");

-- CreateIndex
CREATE INDEX "idx_cost_account_date" ON "costs"("account_id", "date");

-- CreateIndex
CREATE INDEX "idx_cost_category" ON "costs"("category_id");

-- CreateIndex
CREATE UNIQUE INDEX "backoffice_users_email_key" ON "backoffice_users"("email");

-- CreateIndex
CREATE UNIQUE INDEX "device_tokens_token_key" ON "device_tokens"("token");

-- CreateIndex
CREATE INDEX "idx_devicetoken_user" ON "device_tokens"("user_id");

-- CreateIndex
CREATE INDEX "idx_catitem_category" ON "category_items"("category_id");

-- CreateIndex
CREATE UNIQUE INDEX "category_items_category_id_name_key" ON "category_items"("category_id", "name");

-- CreateIndex
CREATE INDEX "idx_entryitem_entry" ON "entry_items"("entry_id");

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_admin_id_fkey" FOREIGN KEY ("admin_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscription_events" ADD CONSTRAINT "subscription_events_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "accounts" ADD CONSTRAINT "accounts_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "account_access" ADD CONSTRAINT "account_access_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "account_access" ADD CONSTRAINT "account_access_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "categories" ADD CONSTRAINT "categories_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "entries" ADD CONSTRAINT "entries_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "entries" ADD CONSTRAINT "entries_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "categories"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "costs" ADD CONSTRAINT "costs_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "categories"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "category_items" ADD CONSTRAINT "category_items_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "categories"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "entry_items" ADD CONSTRAINT "entry_items_entry_id_fkey" FOREIGN KEY ("entry_id") REFERENCES "entries"("id") ON DELETE CASCADE ON UPDATE CASCADE;

