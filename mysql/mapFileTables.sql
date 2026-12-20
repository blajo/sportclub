-- ###########################################################
-- # File:    mapFileTables.sql                               #
-- # -------------------------------------------------------- #
-- # Version control for map files (OCAD, OOM, PDF, ...) and  #
-- # course files (OCAD, Purple Pen, IOF XML, ...).           #
-- # The current version of every file is stored on disk in   #
-- # maptiles/orienteering/<folder>/<FILE_NAME>, where folder #
-- # is kartfiler (FILE_TYPE 'MAP') or banfiler ('COURSE'),   #
-- # the folders the Kartfickan app reads from. Every version #
-- # (also the current one) is archived in                    #
-- # maptiles/orienteering/<folder>/.versions/<MAP_ID>/       #
-- # Databases created before FILE_TYPE existed: run          #
-- # mapFileTypes.sql.                                        #
-- ###########################################################

CREATE TABLE IF NOT EXISTS MAP_FILES (
  MAP_ID                 INT UNSIGNED  NOT NULL AUTO_INCREMENT,
  FILE_TYPE              VARCHAR(10)   NOT NULL DEFAULT 'MAP',  -- 'MAP' (kartfiler) or 'COURSE' (banfiler)
  NAME                   VARCHAR(255)  NOT NULL,                -- Display name, e.g. "Njurunda centrum"
  DESCRIPTION            TEXT          NULL,
  FILE_NAME              VARCHAR(255)  NOT NULL,                -- File name in the folder, unique per FILE_TYPE
  CURRENT_VERSION        INT UNSIGNED  NOT NULL DEFAULT 0,
  CHECKED_OUT_BY_USER_ID INT UNSIGNED  NULL,                    -- NULL = not checked out
  CHECKED_OUT_DATE       DATETIME      NULL,
  CHECKED_OUT_COMMENT    VARCHAR(1000) NULL,
  CRE_BY_USER_ID         INT UNSIGNED  NOT NULL,
  CRE_DATE               DATETIME      NOT NULL,
  PRIMARY KEY (MAP_ID),
  UNIQUE INDEX UIDX_MAP_FILES_TYPE_FILE_NAME (FILE_TYPE, FILE_NAME)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS MAP_FILE_VERSIONS (
  MAP_ID             INT UNSIGNED  NOT NULL,
  VERSION            INT UNSIGNED  NOT NULL,
  ORIGINAL_FILE_NAME VARCHAR(255)  NOT NULL,                    -- Name of the file as it was uploaded
  FILE_SIZE          BIGINT UNSIGNED NOT NULL,
  SHA256             CHAR(64)      NOT NULL,
  COMMENT            VARCHAR(1000) NULL,
  CRE_BY_USER_ID     INT UNSIGNED  NOT NULL,
  CRE_DATE           DATETIME      NOT NULL,
  PRIMARY KEY (MAP_ID, VERSION),
  CONSTRAINT FK_MAP_FILE_VERSIONS_MAP FOREIGN KEY (MAP_ID)
    REFERENCES MAP_FILES(MAP_ID) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
