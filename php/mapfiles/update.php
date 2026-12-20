<?php
//############################################################
//# File:    update.php                                      #
//# Created: 2026-12-14                                      #
//# Author:  JohBla                                          #
//# -------------------------------------------------------- #
//# Actions on version controlled map or course files        #
//# (?type=map|course). JSON body:                           #
//#   { action: 'checkout', mapId, comment }                 #
//#       Logged in users. Locks the file for revision.      #
//#   { action: 'undoCheckout', mapId }                      #
//#       The user who checked out, or an editor.            #
//#   { action: 'restore', mapId, version, comment, force }  #
//#       Editors. Makes an old version current again        #
//#       by adding it as a new version.                     #
//#   { action: 'edit', mapId, name, description }           #
//#       Editors.                                           #
//#   { action: 'import', fileName, name, description }      #
//#       Editors. Starts version control of a file          #
//#       that already exists in the kartfiler or banfiler   #
//#       folder.                                            #
//# Editors are Kartritare for map files, administrators   #
//# and Arrangemangsansvarig for course files (MAPFILES_TYPES in #
//# include/mapfiles.php).                                   #
//############################################################

include_once($_SERVER["DOCUMENT_ROOT"] . "/include/mapfiles.php");

MapFilesRequireLogin();
global $user_id;

$input = json_decode(file_get_contents('php://input'));
if (!is_object($input) || !isset($input->action))
{
  MapFilesFail(400, 'Parametern "action" saknas.');
}

OpenDatabase();

switch ($input->action)
{
  case 'checkout':
    $map = MapFilesGetMap(isset($input->mapId) ? $input->mapId : 0, true);
    if (!is_null($map['CHECKED_OUT_BY_USER_ID']))
    {
      MapFilesFail(409, intval($map['CHECKED_OUT_BY_USER_ID']) === intval($user_id)
        ? 'Du har redan checkat ut ' . MapFilesNoun(false) . '.'
        : MapFilesNoun() . ' är redan utcheckad av någon annan.');
    }
    MapFilesQuery(sprintf(
      "UPDATE MAP_FILES SET CHECKED_OUT_BY_USER_ID = %d, CHECKED_OUT_DATE = '%s', CHECKED_OUT_COMMENT = %s WHERE MAP_ID = %d",
      $user_id,
      MapFilesNow(),
      MapFilesSqlStringOrNull(isset($input->comment) ? $input->comment : null, 1000),
      intval($map['MAP_ID'])));
    break;

  case 'undoCheckout':
    $map = MapFilesGetMap(isset($input->mapId) ? $input->mapId : 0, true);
    if (is_null($map['CHECKED_OUT_BY_USER_ID']))
    {
      break;
    }
    if (intval($map['CHECKED_OUT_BY_USER_ID']) !== intval($user_id) && !MapFilesCanEdit())
    {
      MapFilesFail(403, 'Endast den som checkat ut ' . MapFilesNoun(false) . ', eller den som får ändra filerna, kan ångra utcheckningen.');
    }
    MapFilesQuery(sprintf(
      "UPDATE MAP_FILES SET CHECKED_OUT_BY_USER_ID = NULL, CHECKED_OUT_DATE = NULL, CHECKED_OUT_COMMENT = NULL WHERE MAP_ID = %d",
      intval($map['MAP_ID'])));
    break;

  case 'restore':
    MapFilesRequireEditor();
    $map = MapFilesGetMap(isset($input->mapId) ? $input->mapId : 0, true);
    $version = isset($input->version) ? intval($input->version) : 0;
    $old = MapFilesGetVersion($map['MAP_ID'], $version);
    if (is_null($old))
    {
      MapFilesFail(404, 'Versionen finns inte.');
    }
    if (!is_null($map['CHECKED_OUT_BY_USER_ID']) && intval($map['CHECKED_OUT_BY_USER_ID']) !== intval($user_id)
      && !(isset($input->force) && MapFilesInputBool($input->force)))
    {
      MapFilesFail(409, MapFilesNoun() . ' är utcheckad av någon annan.');
    }
    $archivePath = MapFilesArchivePath($map['MAP_ID'], $version, $map['FILE_NAME']);
    if (!is_file($archivePath))
    {
      MapFilesFail(404, 'Filen för version ' . $version . ' saknas i arkivet.');
    }
    $comment = (isset($input->comment) && trim($input->comment) !== '')
      ? $input->comment
      : 'Återställd från version ' . $version;
    $newVersion = MapFilesAddVersion($map, $archivePath, $old['ORIGINAL_FILE_NAME'], $comment, false);
    $input->version = $newVersion;
    break;

  case 'edit':
    MapFilesRequireEditor();
    $map = MapFilesGetMap(isset($input->mapId) ? $input->mapId : 0, true);
    $name = isset($input->name) ? trim($input->name) : '';
    if ($name === '')
    {
      MapFilesFail(400, MapFilesNoun() . ' måste ha ett namn.');
    }
    MapFilesQuery(sprintf(
      "UPDATE MAP_FILES SET NAME = '%s', DESCRIPTION = %s WHERE MAP_ID = %d",
      \db\mysql_real_escape_string(mb_substr($name, 0, 255)),
      MapFilesSqlStringOrNull(isset($input->description) ? $input->description : null, 65000),
      intval($map['MAP_ID'])));
    break;

  case 'import':
    MapFilesRequireEditor();
    $fileName = isset($input->fileName) ? $input->fileName : '';
    if (MapFilesSanitizeFileName($fileName) !== $fileName)
    {
      MapFilesFail(400, 'Filnamnet eller filtypen är inte tillåten för versionshantering.');
    }
    $currentPath = MapFilesCurrentPath($fileName);
    if (!is_file($currentPath))
    {
      MapFilesFail(404, 'Filen finns inte i ' . MapFilesFolderName() . '-mappen.');
    }
    $result = MapFilesQuery(sprintf("SELECT MAP_ID FROM MAP_FILES WHERE FILE_TYPE = '%s' AND FILE_NAME = '%s'",
      MapFilesDbType(), \db\mysql_real_escape_string($fileName)));
    $exists = \db\mysql_num_rows($result) > 0;
    \db\mysql_free_result($result);
    if ($exists)
    {
      MapFilesFail(409, 'Filen är redan versionshanterad.');
    }
    $name = (isset($input->name) && trim($input->name) !== '') ? trim($input->name) : pathinfo($fileName, PATHINFO_FILENAME);
    MapFilesQuery(sprintf(
      "INSERT INTO MAP_FILES (FILE_TYPE, NAME, DESCRIPTION, FILE_NAME, CURRENT_VERSION, CRE_BY_USER_ID, CRE_DATE) " .
      "VALUES ('%s', '%s', %s, '%s', 0, %d, '%s')",
      MapFilesDbType(),
      \db\mysql_real_escape_string(mb_substr($name, 0, 255)),
      MapFilesSqlStringOrNull(isset($input->description) ? $input->description : null, 65000),
      \db\mysql_real_escape_string($fileName),
      $user_id,
      MapFilesNow()));
    $mapId = \db\mysql_insert_id();
    $map = MapFilesGetMap($mapId, true);
    // Copy (not move) so the file stays in place for Kartfickan the whole time.
    $input->mapId = $mapId;
    $input->version = MapFilesAddVersion($map, $currentPath, $fileName, 'Befintlig fil, före versionshantering', false);
    break;

  default:
    MapFilesFail(400, 'Okänd action "' . $input->action . '".');
}

CloseDatabase();

MapFilesSendJson($input);
?>
