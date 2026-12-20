<?php
//############################################################
//# File:    upload.php                                      #
//# Created: 2026-12-14                                      #
//# Author:  JohBla                                          #
//# -------------------------------------------------------- #
//# Uploads a new map or course file (?type=map|course), or  #
//# a new version of an existing one. Kartritare for map    #
//# files, administrators and Arrangemangsansvarig for       #
//# course files.                                            #
//# multipart/form-data:                                     #
//#   file        The map or course file                     #
//#   mapId       -1 = new file, > 0 = new version           #
//#   name        Display name (new file)                    #
//#   description Description (new file, optional)           #
//#   comment     What has changed in this version           #
//#   force       "true" to upload even though the map is    #
//#               checked out by someone else                #
//# Uploading a new version releases the checkout.           #
//#                                                          #
//# Large map files need upload_max_filesize and             #
//# post_max_size in php.ini to be big enough.               #
//############################################################

include_once($_SERVER["DOCUMENT_ROOT"] . "/include/mapfiles.php");

MapFilesRequireLogin();
global $user_id;

if ($_SERVER['REQUEST_METHOD'] !== 'POST')
{
  MapFilesFail(405, 'Endast POST stöds.');
}

OpenDatabase();
MapFilesRequireEditor();

if (empty($_FILES) && isset($_SERVER['CONTENT_LENGTH']) && intval($_SERVER['CONTENT_LENGTH']) > 0)
{
  MapFilesFail(413, 'Filen är större än servern tillåter (post_max_size = ' . ini_get('post_max_size') . ').');
}
if (!isset($_FILES['file']) || is_array($_FILES['file']['error']))
{
  MapFilesFail(400, 'Ingen fil skickades.');
}

$upload = $_FILES['file'];
switch ($upload['error'])
{
  case UPLOAD_ERR_OK:
    break;
  case UPLOAD_ERR_INI_SIZE:
  case UPLOAD_ERR_FORM_SIZE:
    MapFilesFail(413, 'Filen är större än servern tillåter (upload_max_filesize = ' . ini_get('upload_max_filesize') . ').');
  case UPLOAD_ERR_NO_FILE:
    MapFilesFail(400, 'Ingen fil skickades.');
  default:
    MapFilesFail(500, 'Uppladdningen misslyckades (felkod ' . intval($upload['error']) . ').');
}
if (!is_uploaded_file($upload['tmp_name']))
{
  MapFilesFail(400, 'Ogiltig uppladdning.');
}

$mapId = isset($_POST['mapId']) ? intval($_POST['mapId']) : -1;
$comment = isset($_POST['comment']) ? $_POST['comment'] : null;
$force = isset($_POST['force']) && MapFilesInputBool($_POST['force']);
$originalFileName = $upload['name'];

if ($mapId <= 0)
{
  // ── New file ─────────────────────────────────────
  $name = isset($_POST['name']) ? trim($_POST['name']) : '';
  if ($name === '')
  {
    MapFilesFail(400, MapFilesNoun() . ' måste ha ett namn.');
  }
  $fileName = MapFilesSanitizeFileName(isset($_POST['fileName']) && trim($_POST['fileName']) !== '' ? $_POST['fileName'] : $originalFileName);
  if (is_null($fileName))
  {
    MapFilesFail(400, 'Filnamnet eller filtypen är inte tillåten. Tillåtna filtyper: ' . implode(', ', MapFilesAllowedExtensions()));
  }

  $result = MapFilesQuery(sprintf("SELECT MAP_ID FROM MAP_FILES WHERE FILE_TYPE = '%s' AND FILE_NAME = '%s'",
    MapFilesDbType(), \db\mysql_real_escape_string($fileName)));
  $exists = \db\mysql_num_rows($result) > 0;
  \db\mysql_free_result($result);
  if ($exists)
  {
    MapFilesFail(409, 'Det finns redan en versionshanterad fil med filnamnet "' . $fileName . '". Ladda upp en ny version av den i stället.');
  }
  if (file_exists(MapFilesCurrentPath($fileName)))
  {
    MapFilesFail(409, 'Filen "' . $fileName . '" finns redan i ' . MapFilesFolderName() . '-mappen men är inte versionshanterad. Börja versionshantera den först, och ladda sedan upp en ny version.');
  }

  MapFilesQuery(sprintf(
    "INSERT INTO MAP_FILES (FILE_TYPE, NAME, DESCRIPTION, FILE_NAME, CURRENT_VERSION, CRE_BY_USER_ID, CRE_DATE) " .
    "VALUES ('%s', '%s', %s, '%s', 0, %d, '%s')",
    MapFilesDbType(),
    \db\mysql_real_escape_string(mb_substr($name, 0, 255)),
    MapFilesSqlStringOrNull(isset($_POST['description']) ? $_POST['description'] : null, 65000),
    \db\mysql_real_escape_string($fileName),
    $user_id,
    MapFilesNow()));
  $mapId = \db\mysql_insert_id();
  if ($mapId <= 0)
  {
    MapFilesFail(500, 'Kunde inte skapa ' . MapFilesNoun(false) . '.');
  }
  $map = MapFilesGetMap($mapId, true);
}
else
{
  // ── New version of an existing file ──────────────
  $map = MapFilesGetMap($mapId, true);

  if (MapFilesExtension($originalFileName) !== MapFilesExtension($map['FILE_NAME']))
  {
    MapFilesFail(400, 'Den nya versionen måste ha samma filtyp (.' . MapFilesExtension($map['FILE_NAME']) . ') som ' . MapFilesNoun(false) . '.');
  }
  if (!is_null($map['CHECKED_OUT_BY_USER_ID']) && intval($map['CHECKED_OUT_BY_USER_ID']) !== intval($user_id) && !$force)
  {
    MapFilesFail(409, MapFilesNoun() . ' är utcheckad av någon annan.');
  }
}

$version = MapFilesAddVersion($map, $upload['tmp_name'], $originalFileName, $comment, true);

CloseDatabase();

MapFilesSendJson(array('mapId' => intval($mapId), 'version' => $version));
?>
