BEGIN TRY

BEGIN TRAN;

-- AlterTable
ALTER TABLE [dbo].[Household] ADD [calendarFeedCreatedAt] DATETIME2,
[calendarFeedTokenHash] NVARCHAR(64),
[timeZone] NVARCHAR(64) NOT NULL CONSTRAINT [Household_timeZone_df] DEFAULT 'America/Boise';

-- AlterTable
-- updatedAt is @updatedAt (no database default), so existing rows are
-- backfilled through a temporary UTC default that is dropped right after.
ALTER TABLE [dbo].[MealPlanEntry] ADD [createdAt] DATETIME2 NOT NULL CONSTRAINT [MealPlanEntry_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
[updatedAt] DATETIME2 NOT NULL CONSTRAINT [MealPlanEntry_updatedAt_backfill_df] DEFAULT SYSUTCDATETIME();
ALTER TABLE [dbo].[MealPlanEntry] DROP CONSTRAINT [MealPlanEntry_updatedAt_backfill_df];

-- CreateIndex
CREATE NONCLUSTERED INDEX [Household_calendarFeedTokenHash_idx] ON [dbo].[Household]([calendarFeedTokenHash]);

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
