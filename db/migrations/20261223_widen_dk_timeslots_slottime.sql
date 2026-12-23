/*
  Foodie slot ranges such as '21:30 - 22:30' require 13 characters.
  Existing values are preserved; the column remains required.
*/
IF OBJECT_ID(N'dbo.tbl_dk_timeslots', N'U') IS NULL
    THROW 51000, 'dbo.tbl_dk_timeslots does not exist.', 1;

IF NOT EXISTS (
    SELECT 1
    FROM sys.columns
    WHERE object_id = OBJECT_ID(N'dbo.tbl_dk_timeslots')
      AND name = N'slottime'
      AND system_type_id = TYPE_ID(N'nvarchar')
      AND max_length >= 100
      AND is_nullable = 0
)
BEGIN
    ALTER TABLE dbo.tbl_dk_timeslots
      ALTER COLUMN slottime NVARCHAR(50) NOT NULL;
END;
