<?php
//############################################################
//# File:    mapfiles.php                                    #
//# Created: 2026-12-14                                      #
//# Author:  JohBla                                          #
//# -------------------------------------------------------- #
//# Shared helpers for the version control of map files and #
//# course files. The endpoints take ?type=map (default) or  #
//# ?type=course; the type picks the folder, the allowed     #
//# file types and the FILE_TYPE rows in MAP_FILES.          #
//#                                                          #
//# The current version of every file is stored as           #
//#   maptiles/orienteering/<folder>/<FILE_NAME>             #
//# (folder kartfiler or banfiler), which is where the       #
//# Kartfickan app reads from. Every version (the current    #
//# one included) is archived as                             #
//#   maptiles/orienteering/<folder>/.versions/<MAP_ID>/     #
//#     v<VERSION>.<ext>                                     #
//# The .versions folder is closed for direct web access,    #
//# old versions are only served through download.php.       #
//############################################################

include_once($_SERVER["DOCUMENT_ROOT"] . "/include/db.php");
include_once($_SERVER["DOCUMENT_ROOT"] . "/include/users.php");

const MAPFILES_VERSIONS_FOLDER = '.versions';

// The file types under version control. Only map or course related file
// types are accepted, never anything the web server could execute or render
// as a page (php, html, svg, htaccess, ...).
//   db         FILE_TYPE in MAP_FILES
//   folder     Folder in maptiles/orienteering that Kartfickan reads from
//   noun       Used in error messages, "Kartan finns inte."
//   editors    Groups (description or name in the groups table) that may upload
//              and change files of the type, besides the administrators.
//              Only administrators may stop version control (delete.php).
const MAPFILES_TYPES = array(
  'map' => array(
    'db' => 'MAP',
    'folder' => 'kartfiler',
    'noun' => 'kartan',
    'editors' => array(),
    'extensions' => array(
      'ocd', 'omap', 'xmap', 'ocad',
      'pdf',
      'zip', '7z',
      'png', 'jpg', 'jpeg', 'gif', 'tif', 'tiff', 'tfw', 'jgw', 'pgw', 'wld',
      'kmz', 'kml', 'gpx', 'mbtiles', 'geojson',
      'ocdbak', 'crt'
    )
  ),
  'course' => array(
    'db' => 'COURSE',
    'folder' => 'banfiler',
    'noun' => 'banfilen',
    'editors' => array('Arrangemangsansvarig'),
    'extensions' => array(
      'ocd', 'ocdbak', 'ppen', 'xml',
      'pdf',
      'zip', '7z',
      'gpx', 'kml', 'kmz'
    )
  )
);

function MapFilesTypeConfig()
{
  $type = isset($_GET['type']) ? (string)$_GET['type'] : 'map';
  if (!array_key_exists($type, MAPFILES_TYPES))
  {
    MapFilesFail(400, 'Okänd filtyp "' . $type . '".');
  }
  return MAPFILES_TYPES[$type];
}

// FILE_TYPE of the current request, safe to put in SQL as it is.
function MapFilesDbType()
{
  return MapFilesTypeConfig()['db'];
}

function MapFilesFolderName()
{
  return MapFilesTypeConfig()['folder'];
}

// "Kartan" / "kartan", "Banfilen" / "banfilen"
function MapFilesNoun($capitalized = true)
{
  $noun = MapFilesTypeConfig()['noun'];
  return $capitalized ? mb_strtoupper(mb_substr($noun, 0, 1)) . mb_substr($noun, 1) : $noun;
}

function MapFilesAllowedExtensions()
{
  return MapFilesTypeConfig()['extensions'];
}

function MapFilesDir()
{
  return rtrim($_SERVER["DOCUMENT_ROOT"], '/\\') . '/maptiles/orienteering/' . MapFilesFolderName();
}

function MapFilesVersionsDir($mapId)
{
  return MapFilesDir() . '/' . MAPFILES_VERSIONS_FOLDER . '/' . intval($mapId);
}

function MapFilesArchivePath($mapId, $version, $fileName)
{
  return MapFilesVersionsDir($mapId) . '/v' . intval($version) . '.' . MapFilesExtension($fileName);
}

function MapFilesCurrentPath($fileName)
{
  return MapFilesDir() . '/' . $fileName;
}

function MapFilesEnsureDirs($mapId = null)
{
  $versionsRoot = MapFilesDir() . '/' . MAPFILES_VERSIONS_FOLDER;
  if (!is_dir($versionsRoot) && !mkdir($versionsRoot, 0755, true))
  {
    MapFilesFail(500, 'Kunde inte skapa mappen för versioner.');
  }
  $htaccess = $versionsRoot . '/.htaccess';
  if (!file_exists($htaccess))
  {
    file_put_contents($htaccess,
      "<IfModule mod_authz_core.c>\n  Require all denied\n</IfModule>\n" .
      "<IfModule !mod_authz_core.c>\n  Order allow,deny\n  Deny from all\n</IfModule>\n");
  }
  if (!is_null($mapId))
  {
    $dir = MapFilesVersionsDir($mapId);
    if (!is_dir($dir) && !mkdir($dir, 0755, true))
    {
      MapFilesFail(500, 'Kunde inte skapa versionsmappen för ' . MapFilesNoun(false) . '.');
    }
  }
}

function MapFilesExtension($fileName)
{
  return strtolower(pathinfo($fileName, PATHINFO_EXTENSION));
}

// Returns a safe file name (no path, no leading dot, only "normal" characters)
// or null if the name or its extension is not allowed.
function MapFilesSanitizeFileName($fileName)
{
  $fileName = basename(str_replace('\\', '/', (string)$fileName));
  $fileName = preg_replace('/[^\p{L}\p{N} ._()+-]/u', '_', $fileName);
  $fileName = preg_replace('/\s+/u', ' ', $fileName);
  $fileName = trim($fileName, " .");
  if ($fileName === '' || mb_strlen($fileName) > 200)
  {
    return null;
  }
  if (!in_array(MapFilesExtension($fileName), MapFilesAllowedExtensions(), true))
  {
    return null;
  }
  return $fileName;
}

function MapFilesFail($status, $message)
{
  global $db_conn;
  if (isset($db_conn))
  {
    @mysqli_rollback($db_conn);
  }
  http_response_code($status);
  header("Content-Type: application/json");
  echo json_encode(array('message' => $message));
  exit;
}

function MapFilesSendJson($data)
{
  header("Cache-Control: no-cache, must-revalidate");
  header("Expires: Mon, 26 Jul 1997 05:00:00 GMT");
  header("Content-Type: application/json");
  echo json_encode($data);
  exit;
}

// Requires a logged in (Eventor) user. Answers 403 instead of 401 so the
// browser never shows its own basic-auth dialog.
function MapFilesRequireLogin()
{
  ValidLogin(false, false, true);
}

function MapFilesIsAdmin()
{
  global $cADMIN_GROUP_ID;
  return ValidGroup($cADMIN_GROUP_ID);
}

function MapFilesRequireAdmin()
{
  if (!MapFilesIsAdmin())
  {
    MapFilesFail(403, 'Endast administratörer får göra det här.');
  }
}

// Administrators, and members of the type's editor groups, may upload and
// change files of the current type.
function MapFilesCanEdit()
{
  global $user_id;
  if (MapFilesIsAdmin())
  {
    return true;
  }
  $editors = MapFilesTypeConfig()['editors'];
  if (count($editors) === 0)
  {
    return false;
  }
  $names = implode(', ', array_map(function ($name)
  {
    return "'" . \db\mysql_real_escape_string(mb_strtoupper($name)) . "'";
  }, $editors));
  $result = MapFilesQuery(sprintf(
    "SELECT COUNT(*) AS NUMBER_OF FROM user_groups ug " .
    "INNER JOIN `groups` g ON (g.group_id = ug.group_id) " .
    "WHERE ug.user_id = %d AND (UPPER(g.description) IN (%s) OR UPPER(g.`name`) IN (%s))",
    intval($user_id), $names, $names));
  $row = \db\mysql_fetch_assoc($result);
  \db\mysql_free_result($result);
  return $row && intval($row['NUMBER_OF']) > 0;
}

function MapFilesRequireEditor()
{
  if (!MapFilesCanEdit())
  {
    $editors = MapFilesTypeConfig()['editors'];
    MapFilesFail(403, 'Endast administratörer' . (count($editors) > 0 ? ' och ' . mb_strtolower(implode(', ', $editors)) . 'a' : '') .
      ' får ladda upp och ändra filerna i ' . MapFilesFolderName() . '.');
  }
}

function MapFilesNow()
{
  return date("Y-m-d H:i:s");
}

function MapFilesQuery($sql)
{
  $result = \db\mysql_query($sql);
  if (!$result)
  {
    MapFilesFail(500, 'Databasfel: ' . \db\mysql_error());
  }
  return $result;
}

// Loads one row of the current type, locked for update within the current transaction.
function MapFilesGetMap($mapId, $forUpdate = false)
{
  $result = MapFilesQuery(sprintf(
    "SELECT MAP_ID, NAME, DESCRIPTION, FILE_NAME, CURRENT_VERSION, CHECKED_OUT_BY_USER_ID " .
    "FROM MAP_FILES WHERE MAP_ID = %d AND FILE_TYPE = '%s'" . ($forUpdate ? " FOR UPDATE" : ""),
    intval($mapId), MapFilesDbType()));
  $row = \db\mysql_fetch_assoc($result);
  \db\mysql_free_result($result);
  if (!$row)
  {
    MapFilesFail(404, MapFilesNoun() . ' finns inte.');
  }
  return $row;
}

function MapFilesGetVersion($mapId, $version)
{
  $result = MapFilesQuery(sprintf(
    "SELECT VERSION, ORIGINAL_FILE_NAME, FILE_SIZE, SHA256 FROM MAP_FILE_VERSIONS WHERE MAP_ID = %d AND VERSION = %d",
    intval($mapId), intval($version)));
  $row = \db\mysql_fetch_assoc($result);
  \db\mysql_free_result($result);
  return $row ? $row : null;
}

// Stores $sourceFile as a new version of $map: archives it, inserts the version
// row, makes it the current file in the kartfiler/banfiler folder and releases any
// checkout. $map must have been loaded with MapFilesGetMap(..., true).
// When $moveSource is true the source file is moved (an uploaded file),
// otherwise it is copied.
function MapFilesAddVersion($map, $sourceFile, $originalFileName, $comment, $moveSource)
{
  global $user_id;

  $mapId = intval($map['MAP_ID']);
  $version = intval($map['CURRENT_VERSION']) + 1;
  $fileName = $map['FILE_NAME'];
  $sha256 = hash_file('sha256', $sourceFile);
  $fileSize = filesize($sourceFile);

  if ($fileSize === false || $fileSize <= 0)
  {
    MapFilesFail(400, 'Filen är tom.');
  }

  $current = MapFilesGetVersion($mapId, $map['CURRENT_VERSION']);
  if (!is_null($current) && $current['SHA256'] === $sha256)
  {
    MapFilesFail(409, 'Filen är identisk med nuvarande version (v' . $map['CURRENT_VERSION'] . ').');
  }

  MapFilesEnsureDirs($mapId);
  $archivePath = MapFilesArchivePath($mapId, $version, $fileName);
  $ok = $moveSource ? move_uploaded_file($sourceFile, $archivePath) : copy($sourceFile, $archivePath);
  if (!$ok)
  {
    MapFilesFail(500, 'Kunde inte spara filen i versionsarkivet.');
  }

  MapFilesQuery(sprintf(
    "INSERT INTO MAP_FILE_VERSIONS (MAP_ID, VERSION, ORIGINAL_FILE_NAME, FILE_SIZE, SHA256, COMMENT, CRE_BY_USER_ID, CRE_DATE) " .
    "VALUES (%d, %d, '%s', %d, '%s', %s, %d, '%s')",
    $mapId,
    $version,
    \db\mysql_real_escape_string(mb_substr(basename((string)$originalFileName), 0, 255)),
    $fileSize,
    $sha256,
    MapFilesSqlStringOrNull($comment, 1000),
    $user_id,
    MapFilesNow()));

  MapFilesQuery(sprintf(
    "UPDATE MAP_FILES SET CURRENT_VERSION = %d, CHECKED_OUT_BY_USER_ID = NULL, CHECKED_OUT_DATE = NULL, CHECKED_OUT_COMMENT = NULL " .
    "WHERE MAP_ID = %d",
    $version, $mapId));

  // Publish to the kartfiler/banfiler folder: copy next to the target and rename, so
  // Kartfickan never reads a half written file.
  $tmpPath = MapFilesVersionsDir($mapId) . '/.publish-' . bin2hex(random_bytes(6));
  if (!copy($archivePath, $tmpPath) || !rename($tmpPath, MapFilesCurrentPath($fileName)))
  {
    @unlink($tmpPath);
    @unlink($archivePath);
    MapFilesFail(500, 'Kunde inte publicera filen i ' . MapFilesFolderName() . '-mappen.');
  }

  return $version;
}

function MapFilesSqlStringOrNull($value, $maxLength)
{
  if (!isset($value) || is_null($value) || trim((string)$value) === '')
  {
    return 'NULL';
  }
  return "'" . \db\mysql_real_escape_string(mb_substr(trim((string)$value), 0, $maxLength)) . "'";
}

function MapFilesInputBool($value)
{
  return $value === true || $value === 1 || $value === '1' || $value === 'true';
}
?>
