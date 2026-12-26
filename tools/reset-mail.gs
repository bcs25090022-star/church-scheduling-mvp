// Google Apps Script: sends the "Forgot password" email from the team Gmail.
// Deploy as a web app (Execute as: Me, Who has access: Anyone), then save the web app
// address as the Cloudflare secret MAIL_URL. Keep that address private.
// It can only send this one email, with a link to our own app.
var APP = 'https://church-scheduling-mvp.bcs25090022.workers.dev/#reset=';

function doPost(e) {
  var ok = false;
  try {
    var d = JSON.parse(e.postData.contents);
    var to = String(d.to || '');
    var link = String(d.link || '');
    var token = link.slice(APP.length);
    if (/^[^\s<>,;]+@[^\s<>,;]+$/.test(to) && link.indexOf(APP) === 0 && /^[0-9a-f]{64}$/.test(token)) {
      MailApp.sendEmail({
        to: to,
        name: 'Church Scheduling System',
        subject: 'Reset your password - Church Scheduling System',
        body: 'Hello,\n\nTap this link to choose a new password:\n' + link + '\n\n' +
          'It works once, for 30 minutes. If you did not ask for this, ignore this email. Your password stays the same.\n\n' +
          '请点上面的链接设定新密码。链接只能用一次，30 分钟内有效。如果不是您申请的，请不用理会这封电邮。\n\n' +
          'Church Scheduling System'
      });
      ok = true;
    }
  } catch (err) {
    console.error(err);
  }
  return ContentService.createTextOutput(JSON.stringify({ ok: ok })).setMimeType(ContentService.MimeType.JSON);
}

// Run this once in the editor: Google asks for permission to send email
function allow() {
  Logger.log('Emails left today: ' + MailApp.getRemainingDailyQuota());
}
