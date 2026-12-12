ExpireSmart --- Database Setup & Integration Brief
Use this file as the task brief for Antigravity on the other laptop.
The Supabase project will be created/configured independently on that
laptop. Do not put passwords, API keys, access tokens, or real .env
values in this file or in GitHub.

Goal
Connect the existing ExpireSmart application to Supabase so that real
user accounts and product inventory are saved in the database and loaded
again when the user returns.

Important: Work with the existing project. Do not rebuild the
frontend or replace the current architecture unless there is a clear
technical reason. Inspect the code before making changes.

1. Inspect the existing project first
Identify the frontend framework, current Supabase client setup,
environment variable names, and existing authentication flow.
Inspect all files under supabase/migrations/.
Inspect supabase/config.toml and the existing Edge Functions,
especially supabase/functions/rescue-assistant/.
Check whether the current UI already has product, category,
reminder, household, business, batch, and report models.
Make a short summary of what already exists and what is missing
before changing files.
Reuse and improve existing migrations and code where possible.
Avoid creating duplicate tables, duplicate clients, or duplicate
features.
2. Configure Supabase
On the new laptop:

Create or select the correct Supabase project for ExpireSmart.
Configure the local project to connect to that Supabase project.
Use the environment variable names already expected by the code.
Confirm them from the source; do not guess.
Create a local .env file for development and keep it out of
Git.
Add or update .env.example with placeholder values only.
Never paste real keys or secrets into source files, prompts,
screenshots, or Git commits.
Confirm the frontend can initialize the Supabase client without
exposing a service-role key.
3. Review and apply database migrations
Read every existing SQL migration before applying it.
Check migration filenames and SQL syntax, including any unusual
or duplicated file extensions.
Check table relationships, primary keys, foreign keys, indexes,
defaults, and constraints.
Check whether migrations are safe to run on the intended new
project.
Resolve errors or inconsistencies before applying migrations.
Apply migrations to the intended Supabase project only.
Verify that the expected tables, functions, indexes, and
policies appear in Supabase.
Do not drop or overwrite existing data to make a migration pass.
Stop and explain any destructive change before proceeding.
4. Database capabilities to support
Inspect the existing schema first. Implement only what is missing, and
keep the schema consistent with the current application.

User accounts and profiles
Supabase Authentication for sign-up, sign-in, sign-out, and password
recovery.
A profile linked to the authenticated user.
Support household and business account types if those options exist
in the UI.
Store only the profile information the application actually needs.
Products and inventory
The database should support:

Products owned by a user or business.
Product name, category, quantity, unit, and optional brand.
Purchase date, printed expiry date, and storage location where
provided.
Opened/unopened status, opening date, and user-confirmed
post-opening duration/use-by date where applicable.
Multiple batches of the same product with separate quantities and
expiry dates, especially for business inventory.
Created/updated timestamps and appropriate ownership relationships.
Do not assume a product's expiry date from its barcode. Store
user-confirmed or reliably extracted dates and allow correction.

Reminders
User-specific reminders linked to products or batches.
Reminder date/time, status, and reminder preference.
Support for snoozing and dismissing reminders if those actions exist
in the UI.
Prevent duplicate reminders for the same event where practical.
Inventory activity and reports
Where required by the existing UI, support recorded events such as:

Consumed or used.
Sold.
Donated.
Wasted or discarded.
Stock adjustments.
Use recorded events as the source for reports. Do not calculate rescued,
saved, or recovered value from unverified assumptions.

Business support
If business features are present, support business ownership/membership
and separate inventory access between businesses. A user must not be
able to read or modify another business's records unless explicitly
authorized.

5. Security --- Row Level Security (RLS)
Enable RLS on every table containing user or business data.
Add policies so authenticated users can access only their own
records.
For business records, allow access only to authorized members of
that business, using a verified membership relationship.
Check SELECT, INSERT, UPDATE, and DELETE permissions
separately.
Do not rely only on frontend filtering for security.
Never put the Supabase service-role key in browser/client code.
Test that one user cannot access another user's products,
reminders, batches, or reports.
6. Connect the application to the database
Connect sign-up and sign-in screens to Supabase Auth.
Load the authenticated user's profile and maintain session state
correctly.
Connect add, view, edit, and delete product actions to real
database records.
Ensure inventory reloads after refresh and after signing in
again.
Connect batch operations and inventory activity if these
features exist in the UI.
Replace mock/sample data in live user flows with database data,
while keeping clearly labelled demo data only where needed.
Add loading, empty, success, and error states.
Validate user input before saving.
Ensure deleting a product handles related batches and reminders
safely.
7. Edge Function and AI assistant
Inspect the existing rescue-assistant Edge Function before changing
it.

Confirm what the function currently does and what
request/response format the frontend expects.
Configure any required AI provider key as a Supabase Edge
Function secret, not as a frontend variable.
Deploy the function to the correct Supabase project.
Ensure the function receives only the inventory information
needed for the user's request.
Validate and authorize requests; do not allow users to retrieve
another user's inventory.
Return clear errors when the AI provider is unavailable or a
request fails.
Keep advice cautious for food, medicines, cosmetics, and
household chemicals. Do not recommend consuming, selling, or
donating expired or unsafe products.
Do not invent product details or claim that an item is safe
based only on an AI response.
8. Testing checklist
Test using a normal test account and sample products:

A user can sign up, sign in, and sign out.
A user can add a product and see it in inventory.
Product data remains after page refresh and a new login.
A user can edit and delete their own product.
Different expiry dates produce the correct days-remaining/status
display.
Multiple batches of one product retain separate expiry dates and
quantities.
Reminders are saved and their status changes correctly.
Activity records update reports correctly.
Household and business data are separated correctly.
A second test user cannot access the first user's private data.
The AI assistant works through the deployed function and handles
failures safely.
The application works without console errors in the main user
flows.
9. Git and handover
Work on a separate branch, for example backend-setup.
Do not push directly to main.
Do not overwrite the existing feature/expiresmart branch.
Do not commit .env, service-role keys, AI keys, or other secrets.
Keep migrations in version control.
Commit changes in logical steps and explain what changed.
Provide a handover summary containing:
Supabase tables and relationships created or reused.
Migrations applied.
RLS policies added and how they were tested.
Environment variable names required (names only, no values).
Edge Functions deployed.
Features verified and features still pending.
10. Final instruction to Antigravity
First inspect the existing code and report the current
database/authentication status. Then propose the smallest safe
implementation plan. Make changes incrementally, preserve the current
UI, and test each major step. Ask before any destructive database
operation or any change that could remove existing user data.

Do not claim the database is connected or working until a real test
user can create, save, retrieve, update, and securely access their own
inventory data.