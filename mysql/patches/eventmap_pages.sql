-- ##########################################################
-- # The pages of the events on the event map: section on   #
-- # the web page, place, text, links and images.           #
-- # Only for a database that already has EVENTMAP_EVENTS,  #
-- # a new database gets the same from eventmap.sql.        #
-- # Run it BEFORE the new files in php/eventmap are used.  #
-- ##########################################################

ALTER TABLE EVENTMAP_EVENTS
    ADD COLUMN MENU_PATH VARCHAR(255) NULL AFTER EVENT_STATUS,
    ADD COLUMN PLACE VARCHAR(255) NULL AFTER MENU_PATH,
    ADD COLUMN DESCRIPTION MEDIUMTEXT NULL AFTER PLACE,
    ADD COLUMN LINKS TEXT NULL AFTER DESCRIPTION;

CREATE TABLE IF NOT EXISTS EVENTMAP_FILES (
  EVENT_ID            VARCHAR(40)   NOT NULL,
  SOURCE              VARCHAR(10)   NOT NULL,
  FILE_ID             INT UNSIGNED  NOT NULL,
  ORDER_FIELD         INT           NOT NULL DEFAULT 0,
  CAPTION             VARCHAR(255)  NULL,
  PRIMARY KEY (EVENT_ID, SOURCE, FILE_ID),
  INDEX IDX_EVENTMAP_FILES_FILE (FILE_ID),
  CONSTRAINT FK_EVENTMAP_FILES_FILE FOREIGN KEY (FILE_ID)
  REFERENCES files(file_id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
