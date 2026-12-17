/**
 * Google Apps Script (₹0 Port-443 HTTPS Email Bridge for Render Free Tier)
 * Deploy under venues.portal@gmail.com at https://script.google.com
 *
 * 1. Create a new project in Apps Script -> paste this code.
 * 2. Set Project Settings -> Script Properties -> WEBHOOK_SECRET = <your secret>
 * 3. Deploy -> New deployment -> Web app -> Execute as: Me -> Who has access: Anyone
 * 4. Add EMAIL_WEBHOOK_URL and EMAIL_WEBHOOK_SECRET in Render Environment Variables.
 */
function doPost(e) {
  try {
    var data = JSON.parse(e.postData.contents || '{}');
    var expectedSecret = PropertiesService.getScriptProperties().getProperty('WEBHOOK_SECRET') || '';
    if (expectedSecret && data.secret !== expectedSecret) {
      return ContentService.createTextOutput(JSON.stringify({ ok: false, error: 'Unauthorized' }))
        .setMimeType(ContentService.MimeType.JSON);
    }

    var inlineImages = {};
    var attachments = [];

    if (Array.isArray(data.attachments)) {
      data.attachments.forEach(function (att) {
        var bytes = Utilities.base64Decode(att.contentBase64 || '');
        var blob = Utilities.newBlob(bytes, att.contentType || 'application/octet-stream', att.filename || 'file');
        if (att.cid) {
          inlineImages[att.cid] = blob;
        } else {
          attachments.push(blob);
        }
      });
    }

    MailApp.sendEmail({
      to: data.to,
      replyTo: data.replyTo || 'iqac@sairamce.edu.in',
      subject: data.subject || 'SSCE Central Facilities Notification',
      htmlBody: data.html || '',
      name: data.senderName || 'Sri Sairam IQAC (Central Facilities)',
      inlineImages: inlineImages,
      attachments: attachments,
    });

    return ContentService.createTextOutput(JSON.stringify({ ok: true }))
      .setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService.createTextOutput(JSON.stringify({ ok: false, error: String(err) }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}
