/**
 * Google Apps Script (₹0 Port-443 HTTPS Google Drive Archive Bridge)
 * Deploy under venues.portal@gmail.com at https://script.google.com
 *
 * Setup:
 * 1. Create a new project ("SSCE Drive Archive Bridge") -> paste this code.
 * 2. Project Settings -> Script Properties -> WEBHOOK_SECRET = <your secret>
 * 3. Deploy -> New deployment -> Web app -> Execute as: Me -> Who has access: Anyone
 * 4. Authorize Google Drive access once when prompted.
 * 5. Set DRIVE_WEBHOOK_URL and DRIVE_WEBHOOK_SECRET in Render Environment Variables.
 */
function jsonResponse(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(
    ContentService.MimeType.JSON
  );
}

function getOrCreateRootFolder() {
  var rootName = 'SSCE Portal Archives';
  var existing = DriveApp.getFoldersByName(rootName);
  if (existing.hasNext()) {
    return existing.next();
  }
  return DriveApp.createFolder(rootName);
}

function doPost(e) {
  try {
    var data = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    var expectedSecret =
      PropertiesService.getScriptProperties().getProperty('WEBHOOK_SECRET') || '';

    if (expectedSecret && data.secret !== expectedSecret) {
      return jsonResponse({ ok: false, error: 'Unauthorized Drive bridge request' });
    }

    var action = String(data.action || '').trim();

    if (action === 'ping') {
      var pingRoot = getOrCreateRootFolder();
      return jsonResponse({
        ok: true,
        rootFolderId: pingRoot.getId(),
        rootFolderName: pingRoot.getName(),
        rootFolderUrl: pingRoot.getUrl(),
      });
    }

    if (action === 'init_archive_folder') {
      var root = getOrCreateRootFolder();
      var safeName = String(data.folderName || 'SSCE_Archive')
        .replace(/[^a-zA-Z0-9._\-\s]/g, '_')
        .slice(0, 100);
      var subfolder = root.createFolder(safeName);
      var attachmentsSubfolder = subfolder.createFolder('Permission_Letters');

      return jsonResponse({
        ok: true,
        rootFolderId: root.getId(),
        rootFolderUrl: root.getUrl(),
        folderId: subfolder.getId(),
        folderUrl: subfolder.getUrl(),
        folderName: subfolder.getName(),
        attachmentsFolderId: attachmentsSubfolder.getId(),
      });
    }

    if (action === 'upload_file') {
      var targetFolderId = String(data.folderId || '').trim();
      var filename = String(data.filename || 'archive_file.bin')
        .replace(/[\\/:*?"<>|]/g, '_')
        .slice(0, 180);
      var mimeType = String(data.mimeType || 'application/octet-stream');

      if (!targetFolderId) {
        return jsonResponse({ ok: false, error: 'Missing folderId' });
      }

      var targetFolder = DriveApp.getFolderById(targetFolderId);
      var blob;

      if (typeof data.contentText === 'string') {
        blob = Utilities.newBlob(data.contentText, mimeType, filename);
      } else if (typeof data.contentBase64 === 'string') {
        var bytes = Utilities.base64Decode(data.contentBase64);
        blob = Utilities.newBlob(bytes, mimeType, filename);
      } else {
        return jsonResponse({ ok: false, error: 'Missing file content' });
      }

      var savedFile = targetFolder.createFile(blob);
      return jsonResponse({
        ok: true,
        fileId: savedFile.getId(),
        fileName: savedFile.getName(),
        fileUrl: savedFile.getUrl(),
        size: savedFile.getSize(),
      });
    }

    return jsonResponse({ ok: false, error: 'Unsupported action: ' + action });
  } catch (err) {
    return jsonResponse({ ok: false, error: String(err) });
  }
}
