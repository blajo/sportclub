<?php
//############################################################
//# File:    jsonMapFilesQuery.php                           #
//# Created: 2026-12-14                                      #
//# Author:  JohBla                                          #
//# -------------------------------------------------------- #
//# Lists all version controlled map files (?type=map) or    #
//# course files (?type=course) with their versions and      #
//# checkout status. Requires a logged in user.              #
//# Editors (administrators, and for course files also      #
//# Arrangemangsansvarig) also get the files in the          #
//# kartfiler or banfiler folder that are not yet version    #
//# controlled.                                              #
//############################################################

include_once($_SERVER["DOCUMENT_ROOT"] . "/include/mapfiles.php");

MapFilesRequireLogin();
global $user_id;

OpenDatabase();
$isAdmin = MapFilesIsAdmin();
$canEdit = MapFilesCanEdit();

$userNameSql = "TRIM(CONCAT(IFNULL(u.first_name, ''), ' ', IFNULL(u.last_name, '')))";

$maps = array();
$result = MapFilesQuery(
  "SELECT m.MAP_ID, m.NAME, m.DESCRIPTION, m.FILE_NAME, m.CURRENT_VERSION, " .
  "  m.CHECKED_OUT_BY_USER_ID, DATE_FORMAT(m.CHECKED_OUT_DATE, '%Y-%m-%d %H:%i') AS CHECKED_OUT_DATE, m.CHECKED_OUT_COMMENT, " .
  "  $userNameSql AS CHECKED_OUT_BY_NAME " .
  "FROM MAP_FILES m " .
  "LEFT OUTER JOIN users u ON (u.user_id = m.CHECKED_OUT_BY_USER_ID) " .
  "WHERE m.FILE_TYPE = '" . MapFilesDbType() . "' " .
  "ORDER BY m.NAME");
while ($row = \db\mysql_fetch_assoc($result))
{
  $map = new stdClass();
  $map->mapId = intval($row['MAP_ID']);
  $map->name = $row['NAME'];
  $map->description = $row['DESCRIPTION'];
  $map->fileName = $row['FILE_NAME'];
  $map->currentVersion = intval($row['CURRENT_VERSION']);
  $map->checkedOut = null;
  if (!is_null($row['CHECKED_OUT_BY_USER_ID']))
  {
    $map->checkedOut = new stdClass();
    $map->checkedOut->userId = intval($row['CHECKED_OUT_BY_USER_ID']);
    $map->checkedOut->userName = $row['CHECKED_OUT_BY_NAME'];
    $map->checkedOut->date = $row['CHECKED_OUT_DATE'];
    $map->checkedOut->comment = $row['CHECKED_OUT_COMMENT'];
  }
  $map->versions = array();
  $maps[$map->mapId] = $map;
}
\db\mysql_free_result($result);

$result = MapFilesQuery(
  "SELECT v.MAP_ID, v.VERSION, v.ORIGINAL_FILE_NAME, v.FILE_SIZE, v.SHA256, v.COMMENT, v.CRE_BY_USER_ID, " .
  "  DATE_FORMAT(v.CRE_DATE, '%Y-%m-%d %H:%i') AS CRE_DATE, $userNameSql AS CRE_BY_NAME " .
  "FROM MAP_FILE_VERSIONS v " .
  "INNER JOIN MAP_FILES m ON (m.MAP_ID = v.MAP_ID AND m.FILE_TYPE = '" . MapFilesDbType() . "') " .
  "LEFT OUTER JOIN users u ON (u.user_id = v.CRE_BY_USER_ID) " .
  "ORDER BY v.MAP_ID, v.VERSION DESC");
while ($row = \db\mysql_fetch_assoc($result))
{
  $mapId = intval($row['MAP_ID']);
  if (!isset($maps[$mapId]))
  {
    continue;
  }
  $version = new stdClass();
  $version->version = intval($row['VERSION']);
  $version->originalFileName = $row['ORIGINAL_FILE_NAME'];
  $version->fileSize = intval($row['FILE_SIZE']);
  $version->sha256 = $row['SHA256'];
  $version->comment = $row['COMMENT'];
  $version->createdByUserId = intval($row['CRE_BY_USER_ID']);
  $version->createdByName = $row['CRE_BY_NAME'];
  $version->createdDate = $row['CRE_DATE'];
  array_push($maps[$mapId]->versions, $version);
}
\db\mysql_free_result($result);

// Files in the kartfiler/banfiler folder that are not version controlled yet,
// so an administrator can start tracking files that already exist there.
$untrackedFiles = array();
if ($canEdit && is_dir(MapFilesDir()))
{
  $tracked = array();
  foreach ($maps as $map)
  {
    $tracked[$map->fileName] = true;
  }
  foreach (scandir(MapFilesDir()) as $entry)
  {
    $path = MapFilesDir() . '/' . $entry;
    if ($entry[0] === '.' || !is_file($path) || isset($tracked[$entry]))
    {
      continue;
    }
    $file = new stdClass();
    $file->fileName = $entry;
    $file->fileSize = filesize($path);
    $file->modifiedDate = date("Y-m-d H:i", filemtime($path));
    $file->canImport = MapFilesSanitizeFileName($entry) === $entry;
    array_push($untrackedFiles, $file);
  }
}

CloseDatabase();

MapFilesSendJson(array(
  'userId' => intval($user_id),
  'isAdmin' => $isAdmin,
  'canEdit' => $canEdit,
  'maps' => array_values($maps),
  'untrackedFiles' => $untrackedFiles
));
?>
