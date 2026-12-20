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
