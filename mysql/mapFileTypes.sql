-- ###########################################################
-- # File:    mapFileTypes.sql                                #
-- # -------------------------------------------------------- #
-- # Migration for databases created with the first version   #
-- # of mapFileTables.sql: adds FILE_TYPE so MAP_FILES holds  #
-- # both map files ('MAP', folder kartfiler) and course      #
-- # files ('COURSE', folder banfiler). Existing rows become  #
-- # map files. Run once; new installations get the column    #
-- # from mapFileTables.sql and must not run this.            #
-- ###########################################################

ALTER TABLE MAP_FILES
  ADD COLUMN FILE_TYPE VARCHAR(10) NOT NULL DEFAULT 'MAP' AFTER MAP_ID,
  DROP INDEX UIDX_MAP_FILES_FILE_NAME,
  ADD UNIQUE INDEX UIDX_MAP_FILES_TYPE_FILE_NAME (FILE_TYPE, FILE_NAME);

-- Members of a group with the description (or name) Arrangemangsansvarig may
-- upload and change course files, but not map files (MAPFILES_TYPES in
-- php/include/mapfiles.php). If the club has no such group yet, create one
-- with a group_id that is not taken (SELECT MAX(group_id) FROM `groups`):
-- INSERT INTO `groups` (group_id, `name`, description, email, show_in_calendar)
--   VALUES (10, 'ARRANGEMANG', 'Arrangemangsansvarig', NULL, 'NO');
