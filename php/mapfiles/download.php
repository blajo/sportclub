<?php
//############################################################
//# File:    download.php                                    #
//# Created: 2026-12-14                                      #
//# Author:  JohBla                                          #
//# -------------------------------------------------------- #
//# Downloads a version of a map or course file              #
//# (?type=map|course). Requires a logged in                 #
//# user. JSON body: { mapId, version } (version optional,   #
//# defaults to the current version).                        #
//############################################################

include_once($_SERVER["DOCUMENT_ROOT"] . "/include/mapfiles.php");

MapFilesRequireLogin();

$input = json_decode(file_get_contents('php://input'));
if (!is_object($input) || !isset($input->mapId))
{
  MapFilesFail(400, 'Parametern "mapId" saknas.');
}

OpenDatabase();
$map = MapFilesGetMap($input->mapId);
$version = isset($input->version) && intval($input->version) > 0 ? intval($input->version) : intval($map['CURRENT_VERSION']);
if (is_null(MapFilesGetVersion($map['MAP_ID'], $version)))
{
  MapFilesFail(404, 'Versionen finns inte.');
}
CloseDatabase();

$path = MapFilesArchivePath($map['MAP_ID'], $version, $map['FILE_NAME']);
if (!is_file($path))
{
  MapFilesFail(404, 'Filen för version ' . $version . ' saknas i arkivet.');
}

$downloadName = pathinfo($map['FILE_NAME'], PATHINFO_FILENAME) . '_v' . $version . '.' . MapFilesExtension($map['FILE_NAME']);
$asciiName = preg_replace('/[^A-Za-z0-9._-]/', '_', $downloadName);

while (ob_get_level() > 0)
{
  ob_end_clean();
}
header("Cache-Control: no-cache, must-revalidate");
header("Expires: Mon, 26 Jul 1997 05:00:00 GMT");
header("Content-Type: application/octet-stream");
header("Content-Length: " . filesize($path));
header("Access-Control-Expose-Headers: Content-Disposition");
header("Content-Disposition: attachment; filename=\"" . $asciiName . "\"; filename*=UTF-8''" . rawurlencode($downloadName));
readfile($path);
exit;
?>
