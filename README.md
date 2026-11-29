# Inventory Guardian

You are a senior full-stack engineer. Build a production-ready Inventory Management System as a completely SEPARATE website from the existing United 42 website.

IMPORTANT:

- Do NOT modify United 42.

- Do NOT connect this project to the United 42 database unless explicitly required later.

- This is an independent inventory management application.

- Before writing code, inspect the existing project structure, installed packages, environment variables, and current architecture.

- Reuse the existing stack where practical instead of unnecessarily replacing it.

- Build the system incrementally and verify each major feature.

==================================================

PROJECT GOAL

==================================================

Build a clean, professional inventory management system for a business that handles products, incoming inventory, outgoing inventory, prices, payments, fees, shops, and inventory history.

The system must be designed for long-term business use, not as a simple demo.

Use a modern, clean BLUE WebDevPort-style interface:

- Professional blue/white visual system

- Clean dashboard

- Responsive desktop/tablet/mobile design

- Clear tables and forms

- Easy-to-understand navigation

- Professional business application appearance

- Avoid unnecessary animations or visual clutter

==================================================

AUTHENTICATION & TWO ADMIN ACCOUNTS

==================================================

Create TWO separate admin accounts.

Example:

- Admin Account 1

- Admin Account 2

Both accounts must be able to access the same current inventory/business data.

If Admin 1 adds a product or inventory record:

- Admin 2 must be able to see it.

If Admin 2 adds a product or inventory record:

- Admin 1 must be able to see it.

Both accounts should therefore operate on the same current business dataset.

BUT IMPORTANT:

The two accounts must provide disaster protection against accidental deletion or corruption.

Do NOT implement this as two normal users where a destructive deletion immediately destroys the only copy of the data.

Implement a proper recovery architecture.

Requirements:

1. Maintain the main/current inventory dataset.

2. Maintain independent protected backup/recovery copies.

3. Backups must not be destroyed simply because an admin deletes a record.

4. A destructive action by one admin must not make recovery impossible.

5. Keep an audit/history record of important actions.

6. Record which admin performed each action.

7. Use soft-delete/archive where appropriate instead of permanently deleting important business records immediately.

8. Permanent deletion of critical records should require an additional confirmation and should be restricted.

9. The backup/recovery system must allow restoration of previous data.

The goal is:

Admin 1 and Admin 2 see the same business data,

while a mistake, accidental deletion, corruption, or account-level problem does NOT destroy the only recoverable copy.

If technically appropriate, use:

- shared primary database

- protected backup snapshots

- immutable/versioned backup records

- audit logs

- soft deletion

- recovery points

Do NOT create two completely independent product databases that constantly overwrite each other.

==================================================

MANUAL BACKUP SYSTEM

==================================================

The client specifically needs a manual backup feature.

Create an Admin > Backups section.

The client must be able to click:

"Download Backup"

and download the business data.

The backup should contain important inventory/business data in a portable format.

Prefer a ZIP backup containing:

- products

- inventory records

- stock movements

- incoming records

- outgoing records

- shops

- payment status

- fees

- order/inventory history

- categories

- brands

- settings where appropriate

- audit logs where appropriate

- backup metadata

Use appropriate formats such as:

- CSV files for tables

- JSON snapshot for complete structured data

The backup should include:

- backup date/time

- backup version

- record counts

- system/version information

Also create:

"Backup History"

showing:

- backup date

- created by

- backup type

- status

- record count

- download option if the backup is retained

==================================================

AUTOMATED BACKUP SYSTEM

==================================================

Because this is the Professional package, implement automated backups.

Design the backup system so that:

- backups run automatically on a defined schedule

- multiple backup points are retained

- old backups are not immediately overwritten

- backups can be used for recovery

- backup failures are logged

- admins can see the latest successful backup

- admins can manually create/download a backup at any time

Make the retention policy configurable.

Do not claim a backup exists unless it was actually created successfully.

Admins can configure the daily run time and IANA timezone from Settings. The database scheduler
checks the selected local time and creates at most one automatic backup per local calendar day.

==================================================

SHARED SETTINGS AND ACCOUNT SECURITY

==================================================

Admin settings are stored centrally and shared across staff devices. They include the business
profile used for new invoices, invoice numbering/tax/appearance defaults, payment methods, Stock
In/Out defaults, new-product defaults, backup retention and backup scheduling. Existing invoices
retain their saved business and payment details.

Users can change their own password after confirming the current password. Administrators can
send a secure password-reset email to another account. Configure the `/auth` redirect URL in
Supabase Auth and ensure Supabase email delivery is enabled for password recovery.

Each account must have a unique 2-12 character staff code. Admins assign codes in Staff
Management; the code appears on invoices and is snapshotted on new Stock In/Out records. Existing
accounts need codes assigned after applying `supabase/migrations/20261129220000_staff_account_codes.sql`.
Older stock movements remain without a code.

==================================================

INCOMING INVENTORY (IN)

==================================================

The client specifically requires incoming inventory tracking.

Create an "IN" / "Stock In" workflow.

A Stock In record should support:

- Product / Item

- Quantity / Bottles

- Currency

- Amount / Price

- Carry Fee

- Order Fee

- Date

- Supplier/source if appropriate

- Note

- Created by admin

Supported currencies must include:

- USD

- SGD

- BAHT / THB

- VND

- KWR / KRW

- MMK

Allow the user to enter fees flexibly.

Carry Fee should support:

- fee amount

- fee currency if necessary

- optional name/description

Order Fee should support:

- fee amount

- fee currency if necessary

- optional name/description

The system should calculate and display relevant totals clearly.

When Stock In is completed:

- inventory quantity increases

- a stock movement/history record is created

- the admin who performed the action is recorded

- timestamp is recorded

==================================================

OUTGOING INVENTORY (OUT)

==================================================

Create an "OUT" / Stock Out workflow.

A Stock Out record should include:

- Shop

- Product / Item

- Quantity

- Price

- Payment status

- Note

- Date

- Admin who created the record

Payment status must support:

- PAID

- UNPAID

Shop should be selectable from a managed list.

When Stock Out is completed:

- inventory quantity decreases

- a stock movement/history record is created

- the shop is recorded

- price is recorded

- payment status is recorded

- timestamp is recorded

- admin who performed the action is recorded

Prevent stock from becoming negative unless an authorized admin explicitly allows it.

==================================================

PRODUCT MANAGEMENT

==================================================

Create a Products section.

Each product should support:

- Product name

- SKU / product code

- Brand

- Category

- Product image

- Current stock

- Minimum stock level

- Cost information where applicable

- Notes

- Status

- Created date

- Updated date

Features:

- Add product

- Edit product

- Archive product

- View product

- Search

- Filter

- Sort

Do not permanently delete important inventory history when a product is archived.

==================================================

INVENTORY DASHBOARD

==================================================

Create a professional dashboard showing:

- Total products

- Total current stock

- Low-stock products

- Out-of-stock products

- Recent Stock In

- Recent Stock Out

- Paid vs Unpaid outgoing records

- Recent activity

- Latest backup status

- Quick actions

Quick actions:

- Add Product

- Stock In

- Stock Out

- View Inventory

- View History

- Create Backup

==================================================

INVENTORY LIST

==================================================

Create a main Inventory page with a clean table.

Show useful information such as:

- Product

- SKU

- Category

- Brand

- Current quantity

- Status

- Last movement

- Updated date

Provide:

- Search

- Filter

- Sort

- Pagination

- Low-stock highlighting

- Product details

==================================================

HISTORY

==================================================

Create a complete History section.

Every important inventory event should be recorded.

History should show:

- Date

- Time

- Admin

- Action

- Product

- Quantity

- IN / OUT

- Shop

- Price

- Payment status

- Notes

Filters must include:

- Date

- Month

- Shop

- Product

- Admin

- IN / OUT

- PAID / UNPAID

The screenshot specifically requested history filtering by:

- Date

- Month

- Shop

Make these filters easy to use.

==================================================

SHOP MANAGEMENT

==================================================

Create a Shops section.

Admin can:

- Add shop

- Edit shop

- Archive shop

- View shop history

Each shop should have:

- Shop name

- Contact information if needed

- Address/note if needed

- Status

Shop history should show outgoing inventory associated with that shop.

==================================================

DATA SAFETY

==================================================

This is business inventory data, so data safety is extremely important.

Implement:

- Authentication

- Secure password handling

- Session management

- Authorization

- Input validation

- Server-side validation

- Protection against unauthorized database access

- Audit logging

- Soft delete where appropriate

- Backup verification

- Recovery workflow

- Error handling

- Database constraints

- Transaction-safe inventory updates

Never trust client-side validation alone.

Do not expose database service credentials to the browser.

==================================================

BACKUP & RECOVERY UI

==================================================

Create an Admin > Backups page containing:

1. Create Backup Now

2. Download Backup

3. Backup History

4. Last Successful Backup

5. Backup Status

6. Restore / Recovery section

For restore operations:

- Require strong confirmation

- Clearly explain what will happen

- Never silently overwrite current data

- Prefer restoring into a recovery/staging state first where practical

- Record who performed the restore

- Record restore date/time

- Keep an audit trail

==================================================

DATABASE DESIGN

==================================================

Design a proper relational database.

Suggested entities:

- admins

- products

- categories

- brands

- shops

- inventory

- stock_movements

- stock_in_records

- stock_out_records

- fees

- payments

- audit_logs

- backups

- backup_metadata

- system_settings

You may modify this schema if a better normalized design is appropriate.

Use proper:

- primary keys

- foreign keys

- indexes

- timestamps

- constraints

- relationships

Inventory quantity must not be manually duplicated in multiple places in a way that can easily become inconsistent.

Use transactions for stock changes.

==================================================

CRITICAL TWO-ADMIN DATA PROTECTION

==================================================

Think carefully about this requirement before implementation.

The client wants:

Admin 1:

- sees all current data

- can add data

Admin 2:

- sees all current data

- can add data

Data added by either admin appears for both.

However:

If something goes wrong with Admin 1, Admin 2 must still have access to the recoverable business data.

Therefore:

DO NOT implement "Account 1 database" and "Account 2 database" with uncontrolled synchronization.

Instead build:

CURRENT SHARED DATA

        ↓

PROTECTED BACKUP / RECOVERY LAYER

        ↓

VERSIONED RECOVERY POINTS

Both admins use the same current business dataset, while protected backup copies remain independently recoverable.

If one admin accidentally deletes or corrupts information:

- the current state may change

- but previous backup/recovery points remain available

- the second admin can continue operating

- data can be restored when necessary

The system must never treat a normal admin deletion as permission to destroy all backup copies.

==================================================

EXPORT

==================================================

Allow admins to export inventory/history data.

Support:

- CSV

- JSON

- printable reports where practical

Exports should respect selected filters where appropriate.

==================================================

UI / UX

==================================================

Use a professional WebDevPort-inspired blue design.

Navigation:

Dashboard

Products

Inventory

Stock In

Stock Out

Shops

History

Backups

Settings

Top bar:

- Admin name

- Account indicator

- Notifications/status

- Logout

Make the UI:

- fast

- clean

- responsive

- easy for a non-technical business owner to use

Use clear confirmation dialogs for:

- deletion/archive

- stock adjustments

- backup restore

- permanent actions

==================================================

IMPORTANT DEVELOPMENT RULES

==================================================

1. First inspect the existing project.

2. Do not destroy existing working functionality.

3. Do not rewrite the entire project unnecessarily.

4. Build the database/backend architecture before the UI is finalized.

5. Implement authentication securely.

6. Implement inventory transactions safely.

7. Implement backup/recovery carefully.

8. Test both admin accounts.

9. Test that data created by Admin 1 appears for Admin 2.

10. Test that data created by Admin 2 appears for Admin 1.

11. Test accidental deletion/recovery scenarios.

12. Test manual backup download.

13. Test automated backup creation.

14. Test restore/recovery.

15. Test filters.

16. Test responsive layouts.

17. Fix all errors before considering the feature complete.

Do not use fake/mock data as a substitute for the actual backend.

Do not mark a feature as complete until it has been tested.

==================================================

FINAL DELIVERABLE

==================================================

Deliver a production-ready separate Inventory Management System suitable for long-term business use.

The system should prioritize:

- simplicity

- reliability

- data safety

- recoverability

- accurate stock tracking

- clear history

- secure admin access

- professional UI

- maintainability

Most importantly, implement the client's requested IN, OUT, History, Shop, currency, fee, payment-status, two-admin, manual backup, automated backup, and recovery requirements without modifying United 42.

This project was built with [Lovable](https://lovable.dev).

## Build with Lovable

Continue developing this project in the [Lovable editor](https://lovable.dev/projects/173aff99-2220-4c54-9fc6-06bfc55df740).

- **Ship faster**: describe what you want to build and Lovable handles the code.
- **Stay in sync**: every change made in Lovable is committed straight to this repository.
- **Full ownership**: this code is yours. Push to `main` on GitHub and your changes sync back into Lovable, ready for your next prompt.

## Development

Prefer working locally? You need Node.js and npm — [install with nvm](https://github.com/nvm-sh/nvm#installing-and-updating).

```sh
git clone <this-repository-url>
cd <repository-name>
npm i
npm run dev
```
