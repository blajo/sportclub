<?php
//############################################################
//# File:    delete.php                                      #
//# Created: 2026-12-14                                      #
//# Author:  JohBla                                          #
//# -------------------------------------------------------- #
//# Stops version control of a map or course file           #
//# (?type=map|course). Administrators only.                 #
//# JSON body: { mapId }                                     #
//# The version history (database rows and archived files)   #
//# is removed. The current file is left in the kartfiler or #
//# banfiler folder, so Kartfickan still has it; it shows up #
//# again as a file that is not version controlled.         #
//############################################################

include_once($_SERVER["DOCUMENT_ROOT"] . "/include/mapfiles.php");

MapFilesRequireLogin();

$input = json_decode(file_get_contents('php://input'));
if (!is_object($input) || !isset($input->mapId))
{
  MapFilesFail(400, 'Parametern "mapId" saknas.');
}

OpenDatabase();
MapFilesRequireAdmin();

$map = MapFilesGetMap($input->mapId, true);
$mapId = intval($map['MAP_ID']);

MapFilesQuery(sprintf("DELETE FROM MAP_FILE_VERSIONS WHERE MAP_ID = %d", $mapId));
MapFilesQuery(sprintf("DELETE FROM MAP_FILES WHERE MAP_ID = %d", $mapId));
CloseDatabase();

$dir = MapFilesVersionsDir($mapId);
if (is_dir($dir))
{
  foreach (scandir($dir) as $entry)
  {
    if ($entry !== '.' && $entry !== '..' && is_file($dir . '/' . $entry))
    {
      unlink($dir . '/' . $entry);
    }
  }
  @rmdir($dir);
}

MapFilesSendJson($input);
?>
