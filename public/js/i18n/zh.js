import { formatMonthTitle, parseIso } from '../core/format.js';
import { state } from '../core/state.js';
import { ACTION_WORDS } from '../screens/coordinators.js';

// ---------- Language: English / 中文 (all screen text; typed-in names and details stay as typed) ----------
var LANG_KEY = 'wmc-lang';

var ZH = {
  'Roster': '排班表', 'Members': '成员', 'Availability': '可服事时间', 'My profile': '我的资料', 'Language': '语言',
  'Dark mode': '深色模式', 'Light mode': '浅色模式', 'Log out': '登出', 'Coordinators': '协调员', 'Menu': '菜单',
  'Sign in / Sign up': '登录 / 注册', 'Sign in': '登录', 'Log in': '登录', 'Create account': '创建账户', 'Create an account': '创建账户',
  'Coordinator': '协调员', 'Volunteer': '义工', 'Email': '电邮', 'Password': '密码', 'Confirm password': '确认密码',
  'Full name': '全名', 'Phone (WhatsApp)': '电话（WhatsApp）', 'Your role in church': '您在教会的角色', 'Email (used to log in)': '电邮（用于登录）',
  'Services you usually help plan': '您通常协助安排的崇拜', 'Edit profile': '编辑资料', 'Save': '保存', 'Cancel': '取消', 'Time': '时间', 'Tap to choose': '点击选择', 'Choose a time.': '请选择时间。', 'Tap the hour': '点选小时', 'Tap the minutes': '点选分钟', 'Tap AM or PM': '点选上午或下午', 'Tap Done': '点击完成', 'Done': '完成', 'Add service': '添加崇拜', 'Add a service': '添加崇拜', 'Close': '关闭',
  'Change password': '更改密码', 'Current password': '当前密码', 'New password': '新密码', 'Confirm new password': '确认新密码',
  'Show': '显示', 'Hide': '隐藏', 'Back to roster': '返回排班表', '‹ Back to roster': '‹ 返回排班表',
  'Confirm': '确认', 'Tap again to replace': '再点一次以替换', 'This makes a new roster and replaces the names already on it, from today onwards.': '这会重新排班，并替换今天起已排好的名字。', 'Publish roster': '发布排班', 'Hide from volunteers': '对义工隐藏',
  'Download PDF': '下载 PDF', 'Month': '月份', 'Max duties per person each month': '每人每月最多服事次数',
  'Liturgist': '主礼', 'Praise team': '敬拜团', 'Scripture reader': '读经', 'Usher': '招待', 'AV booth': '影音控制',
  '7:30 am service': '早上 7:30 崇拜', '5:00 pm service': '傍晚 5:00 崇拜', 'Not assigned': '未安排',
  'Assign': '安排', 'Edit': '编辑', 'Delete': '删除', 'Add Member': '添加成员', 'Church group': '教会小组', 'Serving roles': '服事岗位',
  'Usually available for': '通常可服事', 'Morning, 7:30 am': '早上 7:30', 'Evening, 5:00 pm': '傍晚 5:00',
  'Serving interests (optional)': '服事兴趣（可选）', 'Choose a group': '选择小组', 'Choose a church group.': '请选择小组。', 'Choose at least one serving role.': '请至少选择一个服事岗位。', 'Choose at least one service.': '请至少选择一堂崇拜。', 'Enter a name.': '请输入姓名。', 'Tap the services this person usually comes to.': '点选此人通常参加的崇拜。', 'Find a member': '查找成员', 'Not set': '未设定',
  'Sunday School': '主日学', 'Youth': '青少年', 'Young adults': '青年', 'Young parents': '年轻父母', 'Adults': '成人', 'Senior adults': '乐龄',
  'Send sign-in link': '发送登录链接', 'Send link again': '再次发送链接', 'Send on WhatsApp': '用 WhatsApp 发送', 'Copy message': '复制信息',
  'Show message': '显示信息', 'Link opened ✓': '链接已打开 ✓', 'Link sent, not opened yet': '链接已发送，尚未打开',
  'Not replied yet': '尚未回复', 'Replied': '已回复', 'Copy reminder message': '复制提醒信息', 'Everyone is available.': '大家都可以服事。',
  'Add a service or event': '添加崇拜或活动', 'Who is serving how often': '服事次数', 'Needs your attention': '需要处理',
  'My availability': '我的服事时间', 'I can serve': '我可以服事', 'Away': '不在', 'Serving': '服事', 'Service': '崇拜', 'Today': '今天',
  'Not available': '不能服事', 'You serve': '您服事', 'Service or event': '崇拜或活动', 'Outstation': '出外', 'Work': '工作', 'Family': '家庭', 'Not well': '身体不适',
  'Away for several days?': '要离开几天？', 'From': '从', 'To': '到', 'Mark these days not available': '标记这些日子不能服事',
  'Sun': '日', 'Mon': '一', 'Tue': '二', 'Wed': '三', 'Thu': '四', 'Fri': '五', 'Sat': '六',
  'Add for someone who told you directly': '为直接告诉您的人添加', 'Add absence dates': '添加不在日期', 'Member': '成员', 'Reason (optional)': '原因（可选）',
  'Teams': '团队', 'Team name': '团队名称', '+ Make a team': '+ 建立团队', 'Make a team': '建立团队', 'Make team': '建立团队', 'Edit team': '编辑团队', 'Save team': '保存团队',
  'The roster keeps a team in the same service when there is room.': '只要有位置，排班时会让同一团队在同一堂崇拜服事。', 'Tap everyone in this team.': '点选这个团队的所有成员。',
  'Enter a team name.': '请输入团队名称。', 'This team name is already used.': '这个团队名称已被使用。', 'Choose at least two members.': '请至少选择两位成员。',
  'Special arrangements': '特别安排', 'Serve together': '一起服事', 'Download roster': '下载排班表', 'Account:': '账户：',
  'Someone not available': '有人不能服事', 'Not available but on the roster': '不能服事但已排班', 'Service day': '崇拜日',
  'Ready? Share it with volunteers': '准备好了？与义工分享', 'Shared with volunteers': '已与义工分享',
  'Who are you?': '您是谁？', 'Your name': '您的名字', 'Continue': '继续', 'Back': '返回',
  'Choose your role': '选择您的身份', 'Admin': '管理员', 'Worship Roster': '崇拜排班表', 'Upcoming services': '即将举行的崇拜',
  'Log in to plan the roster': '登录以安排排班', 'Serving opportunities and availability': '服事机会与可服事时间',
  'See upcoming worship schedules': '查看即将举行的崇拜安排', 'Back to start': '返回首页', 'Notice': '通告',
  'Only Admin needs to log in. Volunteer and Worship Roster do not.': '只有管理员需要登录。义工和崇拜排班表不需要。',
  '7:30 am · Morning worship': '早上 7:30 · 早堂崇拜', '5:00 pm · Evening worship': '傍晚 5:00 · 晚堂崇拜'
};

export var curLang;

// Every other screen text. Names, event names and other typed-in details stay as typed.
var ZH2 = {
  'Church Scheduling System': '教会排班系统', 'English': 'English', 'Worship Roster': '崇拜排班表',
  'My serving': '我的服事', 'Open slots': '空缺岗位', 'Full roster': '完整排班表', 'My serving dates': '我的服事日期',
  'Open slots you can take': '您可以接的空缺', 'Other open slots': '其他空缺', 'Other days': '其他日子',
  'Loading church data…': '正在载入教会资料…', 'Loading…': '载入中…', 'Loading coordinators…': '正在载入协调员…',
  'Loading the calendar…': '正在载入日历…', 'Loading upcoming services…': '正在载入即将举行的崇拜…',
  'Church data is saved online and shared with all coordinators.': '教会资料保存在网上，所有协调员共用。',
  'All changes saved': '所有更改已保存', 'Not saved': '未保存', 'Saving…': '正在保存…', 'Checking…': '正在检查…',
  'Your last change was not saved. Check your internet connection.': '您上一个更改没有保存。请检查网络连接。',
  'Try again': '再试一次', 'Edit slot': '编辑岗位', 'Close slot editor': '关闭岗位编辑',
  'Main pages': '主页面', 'Switch colour mode': '切换颜色模式', 'Show password': '显示密码', 'Hide password': '隐藏密码',
  'Public view. Anyone can see this page. Names are shown only to people who sign in.': '公开页面。任何人都可以查看此页。只有登录的人才能看到名字。',
  'Names are shown only to people who sign in.': '只有登录的人才能看到名字。',
  'The roster for this month is not out yet. Once it is published, you will see which duties are filled here.': '本月排班表尚未公布。公布后，您可在这里看到哪些岗位已有人服事。',
  'Church calendar': '教会日历', 'Previous month': '上个月', 'Next month': '下个月', 'Roster calendar': '排班日历', 'Availability calendar': '可服事时间日历',
  'No service or event on this day.': '这天没有崇拜或活动。', 'No services on this day.': '这天没有崇拜。',
  'No upcoming services yet.': '暂时没有即将举行的崇拜。', 'The calendar is not set up yet.': '日历尚未设置。',
  'Being planned': '安排中', 'Published': '已发布', 'Services': '崇拜', 'Sunday worship': '主日崇拜', 'Special event': '特别活动',
  'Weekday services': '平日崇拜', 'Christmas season': '圣诞期', 'Everyone available': '大家都可以服事',
  '1st Sunday of Advent': '将临期第一主日', '2nd Sunday of Advent': '将临期第二主日', '3rd Sunday of Advent': '将临期第三主日', '4th Sunday of Advent': '将临期第四主日',
  // login, sign-up, password
  'For church coordinators who plan the roster.': '供安排排班的教会协调员使用。',
  // Recovery codes
  'Recovery code': '恢复码', 'Save your recovery code': '请保存您的恢复码', 'I have saved it': '我已保存',
  'Type your email, the recovery code you saved when you made your account, and a new password.': '请输入您的电邮、创建账户时保存的恢复码，以及新密码。',
  'If you forget your password, you can choose a new one with this code. Save it now, for example take a screenshot. It is shown only once.': '如果忘记密码，您可以用这个恢复码设定新密码。请现在保存，例如截图。它只会显示一次。',
  'Keep it private. You can make a new code any time in My profile.': '请不要给别人看。您可以随时在“我的资料”中制作新的恢复码。',
  'If you forget your password, you can choose a new one with your recovery code. Making a new code stops the old one from working.': '如果忘记密码，您可以用恢复码设定新密码。制作新的恢复码后，旧的就不能再用。',
  'Your new recovery code. Save it now, for example take a screenshot. It is shown only once.': '这是您的新恢复码。请现在保存，例如截图。它只会显示一次。',
  'Make a new recovery code': '制作新的恢复码', 'Could not make a new code.': '无法制作新的恢复码。',
  'Please type your recovery code.': '请输入您的恢复码。', 'e.g. K7QM-2XPA': '例如 K7QM-2XPA',
  'Your account is made.': '您的账户已创建。',
  'Your new password is saved and you are logged in. Your old recovery code no longer works, so save this new one.': '新密码已保存，您已登录。旧的恢复码不能再用，请保存这个新的恢复码。',
  'Your account has no recovery code yet, so we made one for you.': '您的账户还没有恢复码，所以我们为您制作了一个。',
  'That email and recovery code do not match. Check the code and try again.': '电邮和恢复码不相符。请检查恢复码后再试。',
  'Too many wrong tries. Wait 15 minutes, then try again.': '错误次数太多。请等 15 分钟再试。',
  'Password is too long.': '密码太长。',
  'Forgot password?': '忘记密码？', 'Forgot password': '忘记密码', 'New coordinator?': '新协调员？', 'New coordinator? Create an account': '新协调员？创建账户',
  'Already have an account?': '已经有账户？', 'Back to log in': '返回登录', 'Log in with this email': '用这个电邮登录',
  'Create a coordinator account': '创建协调员账户', 'At least 8 characters.': '至少 8 个字符。',
  'At least 8 characters, different from your current one.': '至少 8 个字符，并且与目前的密码不同。',
  'We keep your name, email and phone only to run the church roster.': '您的名字、电邮和电话只用于教会排班。',
  'e.g. Church helper, Worship coordinator': '例如：教会帮手、崇拜协调', 'e.g. Church helper': '例如：教会帮手',
  'Please type your email and password.': '请输入电邮和密码。', 'Please type your full name.': '请输入全名。', 'Please type your name.': '请输入您的名字。',
  'Please type your email.': '请输入电邮。', 'Please type your phone number.': '请输入电话号码。', 'Please type your role in church.': '请输入您在教会的角色。',
  'Please type a valid email address.': '请输入有效的电邮地址。', 'Please type the temporary password.': '请输入临时密码。', 'Please type your current password.': '请输入目前的密码。',
  'Password must be at least 8 characters.': '密码至少要 8 个字符。', 'New password must be at least 8 characters.': '新密码至少要 8 个字符。', 'Password is too long.': '密码太长。',
  'The two passwords are different. Please type them again.': '两个密码不一样。请重新输入。', 'The two passwords do not match.': '两个密码不一样。',
  'The two new passwords are different.': '两个新密码不一样。', "Passwords don't match yet": '两个密码还不一样', 'Correct': '正确',
  'Logging in…': '正在登录…', 'Creating account…': '正在创建账户…', 'Checking your account…': '正在检查您的账户…', 'Sending…': '正在发送…', 'Deleting…': '正在删除…',
  'Could not log in. Please try again.': '无法登录。请再试一次。', 'Could not create the account. Please try again.': '无法创建账户。请再试一次。',
  'Email or password is wrong.': '电邮或密码不正确。', 'New here?': '还没有账户？', 'Sign up first': '请先注册', 'An account with this email already exists. Log in instead.': '这个电邮已有账户。请改为登录。',
  'Name, phone and church role are needed.': '需要填写名字、电话和教会角色。',
  'Type the email you log in with. We will send you a link to choose a new password.': '输入您用来登录的电邮。我们会寄一个链接让您设定新密码。',
  'Send reset link': '发送重设链接', 'Email me a reset link': '电邮重设链接给我', 'Reset password': '重设密码', 'Choose a new password': '设定新密码',
  'Save new password': '保存新密码', 'Temporary password': '临时密码', 'Check your email.': '请查看您的电邮。',
  'If that email has an account, we have sent a reset link. Check your inbox and spam folder.': '如果这个电邮有账户，我们已寄出重设链接。请查看收件箱和垃圾邮件。',
  'Email reset is not set up yet. Ask an admin to reset your password in Coordinators.': '电邮重设尚未设置。请请管理员在“协调员”页面重设您的密码。',
  'We could not send the email right now. Please try again later, or ask an admin to reset your password.': '现在无法寄出电邮。请稍后再试，或请管理员重设您的密码。',
  'This reset link does not work. Ask for a new one.': '这个重设链接无效。请重新申请。', 'This reset link has expired or was already used. Ask for a new one.': '这个重设链接已过期或已使用。请重新申请。',
  'Send it again': '再发一次',
  'Your new password is saved. Please log in with it.': '新密码已保存。请用新密码登录。',
  'is waiting for approval.': '等待批准。', 'Review': '查看',
  'We have sent you a link. Open the email and tap the link to choose a new password.': '我们已寄出链接。请打开电邮，点链接设定新密码。',
  'There is no account with this email. Check the spelling, or create an account.': '这个电邮没有账户。请检查拼写，或创建账户。',
  'This account is turned off. Ask another coordinator to turn it on.': '这个账户已停用。请联系其他协调员启用。',
  'Nothing there? Look in Spam, and check that the email above is spelled correctly. The link works once, for 30 minutes.': '没有收到？请查看垃圾邮件，并检查上面的电邮是否正确。链接只能用一次，30 分钟内有效。',
  'We could not send the email right now. Please try again later.': '现在无法寄出电邮。请稍后再试。',
  'Ask for a new link': '重新申请链接', 'This link does not work.': '这个链接无效。',
  'An admin reset your password. Type the temporary password they sent you, then choose your own.': '管理员已重设您的密码。请输入管理员给您的临时密码，然后设定您自己的密码。',
  'Type your current password first. Then you can choose a new one.': '请先输入目前的密码，然后才能设定新密码。',
  'Type your current password.': '请输入目前的密码。', 'Type your password first.': '请先输入密码。', 'Forgot your current password?': '忘记目前的密码？',
  'Current password is wrong.': '目前的密码不正确。', 'Choose a password different from the old one.': '请设定一个与旧密码不同的密码。',
  'Could not check right now.': '现在无法检查。', 'Could not check right now. Check your internet connection.': '现在无法检查。请检查网络连接。',
  'Could not change your password.': '无法更改密码。', 'Could not save the new password.': '无法保存新密码。',
  'Password changed. Other devices were signed out.': '密码已更改。其他设备已登出。', 'Use My profile to change your own password.': '请在“我的资料”更改您自己的密码。',
  'Your password': '您的密码', 'Password is wrong. Nothing was deleted.': '密码不正确。没有删除任何资料。',
  'Before you can see the roster, another coordinator needs to approve you. Ask them to open': '您要先获得另一位协调员批准才能查看排班表。请他们打开',
  'I have been approved': '我已获批准', 'Not approved yet. Ask another coordinator to tap Approve for you.': '尚未获批准。请另一位协调员为您按“批准”。',
  'Your account is turned off. Ask another coordinator to turn it back on.': '您的账户已停用。请另一位协调员重新启用。', 'This account is turned off. Ask an admin.': '这个账户已停用。请联络管理员。',
  'That account no longer exists.': '这个账户已不存在。', 'You have been logged out. Please log in again.': '您已登出。请重新登录。',
  'You are logged out.': '您已登出。', 'Please sign in again.': '请重新登录。', 'Log in or create an account to plan the roster.': '登录或创建账户以安排排班。',
  'Cannot reach the app': '无法连接', 'Check your internet connection, then try again.': '请检查网络连接，然后再试。',
  'Could not reach the app. Check your internet connection.': '无法连接。请检查网络连接。', 'That did not work. Please try again.': '没有成功。请再试一次。',
  'Too many tries. Wait 15 minutes, then try again.': '尝试次数太多。请等 15 分钟再试。', 'Too many tries. Please wait 15 minutes, or ask your coordinator.': '尝试次数太多。请等 15 分钟，或联络协调员。',
  'Too many requests. Please wait an hour and try again.': '请求太多。请等一小时再试。', 'Too many changes in a short time. Please wait a while and try again.': '短时间内更改太多。请稍等再试。',
  'Something went wrong on the server. Please try again.': '服务器出了问题。请再试一次。',
  // volunteer
  'Tell us the days you are away. No password needed.': '告诉我们您不在的日子。不需要密码。',
  'Type it the way your coordinator saved it.': '请按协调员保存的写法输入。', 'e.g. Mary Tan': '例如：Mary Tan', '‹ Back': '‹ 返回',
  'No member matches that name.': '没有成员叫这个名字。', 'Not you?': '不是您？',
  'We could not find that name. Type it the way the coordinator saved it, or ask your coordinator.': '找不到这个名字。请按协调员保存的写法输入，或联络协调员。',
  'More than one person has that name. Please type your full name.': '有多于一人叫这个名字。请输入全名。',
  'You are no longer on the member list. Ask your coordinator.': '您已不在成员名单上。请联络协调员。',
  'This link does not work. Ask your coordinator for a new one.': '这个链接无效。请向协调员索取新的链接。',
  'This link no longer works. Ask your coordinator for a new one.': '这个链接已失效。请向协调员索取新的链接。',
  'Could not open your page.': '无法打开您的页面。', 'Could not open your roster.': '无法打开您的排班表。', 'Could not load your roster. Try again.': '无法载入您的排班表。请再试一次。',
  'Tap a date you are': '点选您', 'not available': '不能服事', '. Tap it again to undo. It saves straight away.': '的日期。再点一次可取消，会立即保存。',
  'Recorded by the coordinator': '由协调员记录', 'Recorded by a coordinator': '由协调员记录', 'Passed': '已过',
  'For example a holiday. Choose the first and last day.': '例如假期。请选择第一天和最后一天。',
  'Or type a reason (optional)': '或输入原因（可选）', 'Quick reason': '快速选择原因', "I'm available every day this month": '我这个月每天都可以服事',
  'None. You are available every day this month.': '没有。您这个月每天都可以服事。', 'Enter the days you are not available.': '请输入您不能服事的日子。',
  'Choose the first day you are away.': '请选择您不在的第一天。', 'Choose a start and an end date.': '请选择开始和结束日期。', 'Choose up to 3 months at a time.': '每次最多选择 3 个月。',
  'You can update this month and the next 2 months only.': '您只能更新这个月和之后 2 个月。', 'That day has already passed.': '那一天已经过了。',
  'The month has changed. Reload the page.': '月份已改变。请重新载入页面。',
  'Not saved. Check your internet connection and try again.': '未保存。请检查网络连接后再试。', 'Not saved. Please try again.': '未保存。请再试一次。',
  'Saved. You are on the roster that day, so the coordinator will be told.': '已保存。您那天已在排班表上，我们会通知协调员。',
  'Your coordinator recorded this date. Ask them if it needs to change.': '这个日期由协调员记录。如需更改，请联络协调员。',
  'Okay, we told the coordinator. The slot is open for others to take.': '好的，我们已通知协调员。这个岗位开放给其他人接。',
  "I'll be there": '我会到', "I can't make it": '我不能来', "I'll take it": '我来接', 'Find someone else': '找其他人',
  'Confirmed': '已确认', 'All confirmed. Thank you for serving!': '全部已确认。谢谢您的服事！', 'Thank you for serving!': '谢谢您的服事！',
  'No open slots that fit you right now.': '目前没有适合您的空缺。', 'Nothing that fits you right now.': '目前没有适合您的。',
  'You are not on the roster this month. Want to help? See the open slots.': '您这个月不在排班表上。想帮忙吗？请看空缺岗位。',
  'See open slots': '查看空缺', 'Change my away dates': '更改我不在的日子', 'Tell us your away dates': '告诉我们您不在的日子',
  'You can still change them until the roster is out.': '排班表公布前您仍可更改。',
  'The coordinator is planning it now. Which days are you away? It takes 10 seconds.': '协调员正在安排。您哪些日子不在？只需 10 秒。',
  'The roster is not out yet.': '排班表尚未公布。', 'The church has not set up a roster yet.': '教会尚未设置排班表。',
  'Serving days are shown once the roster is published.': '排班表发布后会显示服事日子。',
  'Your name is highlighted. This page always shows the latest version.': '您的名字已标示。此页面一直显示最新版本。',
  'These need someone with a different role. Know someone? Tell them.': '这些需要不同岗位的人。认识合适的人吗？请告诉他们。',
  'Someone else may have taken it, or it no longer fits you. Reload the page.': '可能已有人接了，或已不适合您。请重新载入页面。',
  'That slot is no longer yours. Reload the page.': '这个岗位已不是您的。请重新载入页面。',
  'Open the personal link from your coordinator to confirm or swap dates.': '请打开协调员给您的个人链接来确认或调换日期。',
  'No password needed. Please keep it to yourself.': '不需要密码。请不要转发给别人。',
  'Someone': '有人', 'Someone else': '其他人', 'TBC': '待定', 'Needs someone': '需要人手', 'Still needed:': '仍需要：', 'Date': '日期', 'Duty': '岗位',
  'Who is serving': '谁在服事', 'On the roster:': '在排班表上：', 'You serve:': '您服事：',
  // admin roster
  'Roster settings': '排班设置', 'Share with volunteers': '与义工分享',
  'Tap Confirm to fill every Sunday service fairly. Absence dates and monthly limits are respected.': '生成排班会公平地安排每个主日崇拜，并遵守不在日期和每月上限。',
  'Make the roster to fill this day.': '请生成排班来安排这一天。',
  'Tap a day to see its duties. Tap any other day to add a service or event.': '点选一天查看岗位。点选其他日子可添加崇拜或活动。',
  'A one-page PDF of the whole month. Print it for the notice board or send it to volunteers on WhatsApp.': '整个月的一页 PDF。可打印贴在布告板，或用 WhatsApp 发给义工。',
  'For example, a Christmas service or a prayer night.': '例如圣诞崇拜或祷告会。',
  'Tap to choose one or more roles.': '点选一个或多个岗位。', 'No role chosen yet': '还没选择岗位', '+ Add a role': '+ 添加岗位', 'Add a role': '添加岗位',
  'People needed': '所需人数', 'New role name': '新岗位名称',
  'Everyone in the church can be given this role. Set how many people it needs on the': '教会中每个人都可以担任此岗位。所需人数请到', 'page.': '页设定。', 'Change number': '更改人数', 'Save anyway': '仍要保存', 'e.g. Sunday School': '例如 儿童主日学',
  'Enter a number from 1 to 30.': '请输入 1 到 30 的数字。',
  'Role name': '岗位名称', 'People per service': '每堂崇拜人数', 'Add role': '添加岗位', 'Added': '已添加', 'Roles you added': '您添加的岗位', 'Tap again to remove': '再点一次以移除',
  'Enter a role name.': '请输入岗位名称。', 'This role is already in the list.': '这个岗位已在列表中。', 'You can add up to 15 roles.': '最多可添加 15 个岗位。',
  'This takes the role off all members and rosters.': '这会从所有成员和排班表中移除此岗位。',
  'Added on this day': '这天添加的', 'Add': '添加', 'Name': '名称', 'Christmas carol night': '圣诞报佳音之夜',
  'How many people for each role?': '每个岗位需要几人？', 'Save anyway': '仍然保存', 'Remove': '移除', 'Choose a time': '选择时间',
  'AM': '上午', 'PM': '下午', 'Enter a name for this service or event.': '请输入崇拜或活动的名称。', 'Choose at least one duty (for example 1 usher).': '请至少选择一个岗位（例如 1 位招待）。',
  'This slot needs someone. Choose a volunteer below.': '这个岗位需要人。请在下面选择义工。', 'Currently assigned': '目前安排', 'Clear this slot': '清空这个岗位',
  'Mark absent this Sunday': '标记这个主日不在', 'Marked absent on roster': '已在排班表标记不在', 'Best choice': '最佳人选',
  'Best matches are at the top. Amber names are absent, paused or already serving this Sunday.': '最合适的排在最上面。橙色名字表示不在、暂停或这个主日已在服事。',
  'Absent': '不在', 'Absent on this date': '这天不在', 'Already serving this Sunday': '这个主日已在服事', 'Paused from serving': '暂停服事',
  'Nobody is on this roster yet. Tap Confirm to fill it, or choose people for a role first.': '排班表上还没有人。请点“确认”自动排班，或先为岗位选择人员。',
  'Choose person': '选择人员', 'Choose people': '选择人员', 'Change': '更换', 'Not needed': '不需要', 'Different from the usual Sunday': '和平常主日不同', 'Save for this day': '只保存这一天',
  'Both services on this day need the same number.': '这一天的两堂崇拜人数相同。',
  'Before you confirm, tap a date to set how many people you need.': '确认前，请先点选日期设定所需人数。', 'Enter a number from 0 to 30.': '请输入 0 到 30 的数字。',
  'Every Sunday needs at least 1. For 0, use Save for this day.': '每个主日至少需要 1 人。若要设为 0，请点“只保存这一天”。',
  'Then choose who can do it on the': '谁可以担任，请到',
  'Swap with': '对调', 'Every slot is filled.': '每个岗位都已安排。', 'Roster clash': '排班冲突', 'Look for "! Check": the person may be away or already serving that Sunday.': '留意“! 检查”：此人可能不在或那个主日已在服事。',
  '! Check': '! 检查', 'Deleted member': '已删除的成员', 'Member was deleted': '成员已被删除', 'Removed member': '已移除的成员',
  'Published just now. Volunteers see changes straight away.': '刚刚发布。义工会立即看到更改。',
  'Updated by someone else': '由其他人更新', 'Updated by them': '由他们更新', 'Recent activity': '最近动态', 'Latest updates': '最新更新',
  'The PDF maker is still loading. Check your internet connection and try again.': 'PDF 工具仍在载入。请检查网络连接后再试。',
  'This view cannot save files. Open the page in a web browser to download the PDF.': '这个画面无法保存文件。请在浏览器打开此页面下载 PDF。',
  'Download cancelled.': '已取消下载。', 'Copied as text. Paste it into WhatsApp.': '已复制为文字。请贴到 WhatsApp。', 'Copied. Paste it in WhatsApp.': '已复制。请贴到 WhatsApp。',
  'Select the text above and copy it.': '请选取上面的文字并复制。', 'Press Ctrl+C or long-press to copy': '按 Ctrl+C 或长按来复制',
  'Swap some of their roles to someone else.': '把他们的部分岗位换给其他人。', 'Please confirm': '请确认', 'Not available.': '不能服事。',
  // members
  'Church volunteers': '教会义工', 'Tap Edit to change a member\'s details.': '点“编辑”更改成员资料。', 'e.g. Joseph Wong': '例如：Joseph Wong',
  'e.g. Wants to learn AV, likes welcoming newcomers': '例如：想学影音，喜欢接待新朋友', 'Type a name': '输入名字',
  'Morning only': '只限早堂', 'Evening only': '只限晚堂', 'Active': '服事中', 'Paused': '暂停', 'Paused, not scheduled': '暂停，不安排',
  'Serving status': '服事状态', 'Serving interests': '服事兴趣', 'Changes save automatically.': '更改会自动保存。',
  'Pause a member who has asked for a rest. They are not scheduled until you set them back to Active.': '成员要求休息时可暂停。在改回“服事中”之前不会被安排。',
  'Delete this member': '删除这位成员', 'Removes them from the list and every roster.': '从名单和所有排班表中移除。', 'They will be removed from every roster.': '会从所有排班表中移除。',
  'No members yet.': '还没有成员。', 'No members yet. Use Add Member above to get started.': '还没有成员。请用上面的“添加成员”开始。',
  'No roles ticked yet': '尚未选择岗位', 'No roles': '没有岗位',
  'Keep at least one serving role. Choose another role first.': '请保留至少一个服事岗位。请先选择另一个岗位。',
  'Keep at least one service. Choose the other one first.': '请保留至少一堂崇拜。请先选择另一堂。',
  'Link two members who should serve on the same Sunday, such as married couples.': '连结应在同一个主日服事的两位成员，例如夫妇。',
  'And member': '和成员', 'Choose a member': '选择成员', 'Keep apart': '分开服事', 'Add at least two members first.': '请先添加至少两位成员。',
  'Choose two members.': '请选择两位成员。', 'Choose two different members.': '请选择两位不同的成员。',
  'That member was not found. Save your changes and try again.': '找不到这位成员。请保存更改后再试。',
  // availability (admin)
  'Volunteer replies': '义工回复', 'Replies': '回复', 'Reminder message': '提醒信息', 'Everyone has replied.': '大家都已回复。', 'No replies yet.': '还没有回复。',
  'Send one reminder in the WhatsApp group instead of messaging each person.': '在 WhatsApp 群组发一次提醒就好，不用逐个发信息。',
  'Dates people are not available count straight away, so the': '大家标记的不能服事日期会立即生效，所以',
  'never puts them on those days.': '不会把他们排在那些日子。', 'available every day': '每天都可以',
  'Members are not scheduled on their absence dates.': '成员在不在日期不会被安排。', 'Record absence dates': '记录不在日期',
  'No absence dates yet. When a member tells you they can\'t serve, add the dates above.': '还没有不在日期。成员告诉您不能服事时，请在上面添加。',
  'e.g. Work trip': '例如：公干', 'Please pick a member and both dates.': '请选择成员和两个日期。', 'Methodist Church Sibu · Worship Roster': 'Methodist Church Sibu · 崇拜排班表',
  'No members yet. Add members on the': '还没有成员。请先在', 'page, then send each one their link.': '页面添加成员，然后发链接给每一位。',
  'page first, then record their absence dates here.': '页面添加成员，然后在这里记录他们的不在日期。',
  // profile, coordinators
  'Profile saved.': '资料已保存。', 'Could not save your profile.': '无法保存资料。',
  'People who can log in and change the roster.': '可以登录并更改排班表的人。', 'Only admins can see this page.': '只有管理员可以查看此页。',
  'Only approve people you know are helping plan the roster.': '只批准您知道在帮忙安排排班的人。', 'Approve': '批准', 'Reject': '拒绝',
  'No one is waiting. New sign-ups will show here.': '没有人在等候。新注册会显示在这里。', 'Turn off account': '停用账户', 'Turn on account': '启用账户', 'Turned off': '已停用',
  'Could not load the coordinator list. Check your internet connection.': '无法载入协调员名单。请检查网络连接。',
  'You are the only admin. Make someone else admin first.': '您是唯一的管理员。请先让其他人成为管理员。',
  'Send it to them on WhatsApp. They will choose their own password when they log in. This is shown only once.': '请用 WhatsApp 发给他们。他们登录时会设定自己的密码。这只会显示一次。',
  'Start fresh': '重新开始', 'Delete church data': '删除教会资料', 'Delete all church data': '删除所有教会资料', 'Delete everything': '删除全部',
  'Deletes all members, rosters and away dates. Coordinator accounts stay. This cannot be undone.': '删除所有成员、排班表和不在日期。协调员账户会保留。此操作无法复原。',
  'Deletes every coordinator account (yours too), all members, rosters and away dates. The app goes back to empty. This cannot be undone.': '删除所有协调员账户（包括您的）、所有成员、排班表和不在日期。系统会回到空白。此操作无法复原。',
  'Could not delete. Try again.': '无法删除。请再试一次。', 'Tap again to confirm': '再点一次确认', 'Tap again to reject': '再点一次拒绝', 'Tap again to remove': '再点一次移除',
  'Tap again to reset': '再点一次重设', 'Tap again to turn off': '再点一次停用', 'Tap again: this deletes it for everyone': '再点一次：这会为所有人删除',
  'Could not load the church data. Check your internet connection and': '无法载入教会资料。请检查网络连接并',
  'Could not load the roster. Check your internet connection, then reload the page.': '无法载入排班表。请检查网络连接，然后重新载入页面。',
  'Could not save. Please try again.': '无法保存。请再试一次。', 'Could not send. Please try again.': '无法发送。请再试一次。', 'Could not make the link. Try again.': '无法生成链接。请再试一次。',
  'Add any special events on the calendar first, then tap': '请先在日历上添加特别活动，然后点上面的', 'above.': '。',
  'Not available. Find someone else': '不能服事。请找其他人', 'On roster': '已在排班表', 'Plan the roster, members and absence dates.': '安排排班表、成员和不在日期。',
  'See all updates on': '所有更新请看', 'Thanks,': '谢谢，', 'Hi': '您好，', 'reload the page': '重新载入页面',
  'The link sent earlier no longer works. Ask them to use this one.': '之前发的链接已失效。请他们用这个。',
  '. It lets them sign in without a password, so send it only to them.': '。他们不用密码就能登录，所以只发给本人。',
  'volunteers, thank you for serving!': '的义工们，谢谢您们的服事！', '✓ All duties filled': '✓ 所有岗位已安排', '✓ Confirmed': '✓ 已确认',
  '✓ Passwords match': '✓ 两个密码一样', 'page, then generate the roster.': '页面添加成员，然后生成排班。',
  'and tap': '然后点', 'Check your email': '请查看您的电邮', 'Didn\'t get it? Send again': '没收到？再发一次', 'Back to log in': '返回登录', 'Password changed': '密码已更改', 'Continue': '继续',
  'The link works for 30 minutes and only once. If you can\'t find it, check your spam folder.': '链接 30 分钟内有效，而且只能用一次。如果找不到，请查看垃圾邮件。',
  'Your new password is saved and you are now logged in. Any other devices were logged out.': '新密码已保存，您现在已登录。其他设备已登出。',
  'Type your new password twice. After saving, you will be logged in.': '请输入新密码两次。保存后会自动登录。',
  'If': '如果', 'has an account, we have sent it a link to choose a new password.': '有账户，我们已寄出设定新密码的链接。', 'Changes not published yet': '更改尚未发布', 'Publish changes': '发布更改',
  'Volunteers can see this roster.': '义工可以看到这份排班表。', 'My serving days': '我的服事日子',
  'No duties this month yet.': '这个月还没有服事。', 'No duties this month yet. The roster is not out yet.': '这个月还没有服事。排班表尚未公布。', 'Send': '发送', 'Absence dates': '不在日期', 'Waiting for approval': '等候批准', 'Signed in as': '登录身份：', 'Nothing to show yet.': '暂时没有内容。', 'Nothing yet.': '暂时没有。', 'Downloaded': '已下载', 'Printed': '已打印', 'Done': '完成'
};

// Text with changing parts (counts, dates, names). Each part is translated too, so dates come out in Chinese.
var ZH_RULES = [
  [/^This takes (.+) off the roster for some services\. Tap Save anyway to confirm\.$/, function (n) { return '这会将 ' + n + ' 从部分崇拜的排班中移除。点“仍要保存”以确认。'; }],
  [/^All (\d+) places are taken\. Untick someone first\.$/, function (n) { return n + ' 个名额已满。请先取消一位。'; }],
  [/^Too many people ticked\. Untick (\d+)\.$/, function (n) { return '勾选的人太多，请取消 ' + n + ' 位。'; }],
  [/^(\d+) members? chosen$/, function (n) { return '已选 ' + n + ' 位成员'; }],
  [/^(\d+) roles? chosen$/, function (n) { return '已选 ' + n + ' 个岗位'; }],
  [/^Signed in as (.+)$/, function (n) { return '登录身份：' + n; }],
  [/^Hi (.+)$/, function (n) { return '您好，' + n; }],
  [/^(\d+) of (\d+)$/, function (a, b) { return a + ' / ' + b; }],
  [/^(\d+) of (\d+) roles filled(, .*)?$/, function (a, b, c) { return '已安排 ' + a + ' / ' + b + ' 个岗位' + (c ? '，' + zhOf(c.slice(2)) : ''); }],
  [/^(\d+) people are waiting for approval\.$/, function (n) { return '有 ' + n + ' 人等待批准。'; }],
  [/^(\d+) away$/, function (n) { return n + ' 人不在'; }],
  [/^(\d+) not available(, roster clash)?$/, function (n, c) { return n + ' 人不能服事' + (c ? '，排班冲突' : ''); }],
  [/^([^A-Za-z]+?),? (\d+) not available(, roster clash)?$/, function (d, n, c) { return d + '，' + n + ' 人不能服事' + (c ? '，排班冲突' : ''); }],
  [/^Updated by them (.+)$/, function (t) { return '由他们更新 ' + t; }],
  [/^(\d+) slots?$/, function (n) { return n + ' 个岗位'; }],
  [/^(\d+) dut(?:y|ies)$/, function (n) { return n + ' 个岗位'; }],
  [/^(\d+) confirmed$/, function (n) { return n + ' 人已确认'; }],
  [/^(\d+) not confirmed yet$/, function (n) { return n + ' 人尚未确认'; }],
  [/^(\d+) (liturgist|praise team|scripture reader|usher|av booth)$/i, function (n, r) { return n + ' 位' + zhRole(r); }],
  [/^(\d+ (?:liturgist|praise team|scripture reader|usher|av booth)(?:, \d+ (?:liturgist|praise team|scripture reader|usher|av booth))+)$/i, function (all) { return all.split(', ').map(function (x) { var m = /^(\d+) (.+)$/.exec(x); return m ? m[1] + ' 位' + zhRole(m[2]) : x; }).join('、'); }],
  [/^Being planned · (\d+) duties$/, function (n) { return '安排中 · ' + n + ' 个岗位'; }],
  [/^Published · (\d+) of (\d+) filled$/, function (a, b) { return '已发布 · 已安排 ' + a + ' / ' + b; }],
  [/^(.+) · (\d+) of (\d+) filled$/, function (s, a, b) { return s + ' · 已安排 ' + a + ' / ' + b; }],
  [/^(Absence dates|Church volunteers|Coordinators|Not replied yet|Replied|Waiting for approval|Needs your attention|Not available in [^(]+) \((\d+)\)$/, function (w, n) { return zhOf(w) + '（' + n + '）'; }],
  [/^Not available in (.+)$/, function (m) { return m + '不能服事的日子'; }],
  [/^volunteers updated their availability for (.+)$/, function (m) { return '位义工已更新' + m + '的可服事时间'; }],
  [/^Updates by itself every 30 seconds\.(?: Last checked (.+?)\.)? Tap a date to see who and why\.$/, function (t) { return '每 30 秒自动更新。' + (t ? '上次检查：' + t + '。' : '') + '点选日期查看是谁和原因。'; }],
  [/^All changes saved\. Last saved by (.+), (.+)$/, function (n, w) { return '所有更改已保存。最后由 ' + n + ' 于 ' + w + ' 保存'; }],
  [/^(.+) changed the data at the same time\. You are now seeing the latest version; please redo your last change\.$/, function (n) { return n + ' 同时更改了资料。您现在看到的是最新版本，请重做您上一个更改。'; }],
  [/^Saved: not available on (.+)\.$/, function (d) { return '已保存：' + d + ' 不能服事。'; }],
  [/^Saved: you can serve on (.+)\.$/, function (d) { return '已保存：' + d + ' 可以服事。'; }],
  [/^Saved: available every day in (.+)\.$/, function (m) { return '已保存：' + m + '每天都可以服事。'; }],
  [/^Saved: (\d+) days? not available\.( You were on the roster in that time, so the coordinator will be told\.)?$/, function (n, x) { return '已保存：' + n + ' 天不能服事。' + (x ? '您在那段时间已在排班表上，我们会通知协调员。' : ''); }],
  [/^✓ Saved at (.+)$/, function (t) { return '✓ 已于 ' + t + ' 保存'; }],
  [/^Last updated (.+)$/, function (t) { return '最后更新：' + t; }],
  [/^Confirmed\. See you on (.+)!$/, function (d) { return '已确认。' + d + ' 见！'; }],
  [/^Thank you! You are now (.+) on (.+)\.$/, function (r, d) { return '谢谢！您现在是 ' + d + ' 的' + r + '。'; }],
  [/^You are on the roster: (.+)\. The coordinator has been told\.$/, function (x) { return '您已在排班表上：' + x + '。我们已通知协调员。'; }],
  [/^You serve: (.+)$/, function (x) { return '您服事：' + x; }],
  [/^Not available for the (.+) service$/, function (s) { return '不能参加' + s + '崇拜'; }],
  [/^Should be kept apart from (.+)$/, function (n) { return '应与 ' + n + ' 分开'; }],
  [/^Should serve with (.+)$/, function (n) { return '应与 ' + n + ' 一起服事'; }],
  [/^Kept apart from (.+)$/, function (n) { return '与 ' + n + ' 分开'; }],
  [/^Serves with (.+)$/, function (n) { return '与 ' + n + ' 一起服事'; }],
  [/^Will have (\d+) duties this month$/, function (n) { return '这个月会有 ' + n + ' 次服事'; }],
  [/^Monthly limit is set to (\d+) duties\.$/, function (n) { return '每月上限为 ' + n + ' 次服事。'; }],
  [/^Over the monthly limit \((\d+)\)$/, function (n) { return '超过每月上限（' + n + '）'; }],
  [/^Serving interests: (.+)$/, function (x) { return '服事兴趣：' + x; }],
  [/^Tap again to delete (.+)$/, function (n) { return '再点一次删除 ' + n; }],
  [/^(.+) is already in the member list\.$/, function (n) { return n + ' 已在成员名单上。'; }],
  [/^Edit (.+)$/, function (n) { return '编辑 ' + n; }],
  [/^Usher (\d+)$/, function (n) { return '招待 ' + n; }],
  [/^(.+) \(you\)$/, function (n) { return n + '（您）'; }],
  [/^Volunteers still see the roster you published (.+)\. Publish to share your changes\.$/, function (w) { return '义工看到的仍是您' + w + '发布的排班表。发布后才会看到您的更改。'; }],
  [/^Full roster · (.+)$/, function (m) { return '完整排班表 · ' + m; }],
  [/^No free (.+) this day\. Everyone below has a clash, so pick carefully or ask someone new\.$/, function (r) { return '这天没有空的' + zhRole(r) + '。下面每个人都有冲突，请小心选择或找新的人。'; }],
  [/^No volunteers have (.+) ticked yet\.$/, function (r) { return '还没有义工选了' + zhRole(r) + '。'; }],
  [/^One (less|more) (.+)$/, function (x, r) { return zhRole(r) + (x === 'less' ? '减少一人' : '增加一人'); }],
  [/^(\d+) people needed$/, function (n) { return '需要 ' + n + ' 人'; }],
  [/^(\d+) more needed$/, function (n) { return '还需要 ' + n + ' 人'; }],
  [/^Choose up to (\d+) people$/, function (n) { return '最多选择 ' + n + ' 人'; }],
  [/^(\d+) of (\d+) chosen$/, function (n, m) { return '已选 ' + n + ' / ' + m; }],
  [/^Mark (.+) absent this Sunday$/, function (n) { return '标记 ' + n + ' 这个主日不在'; }],
  [/^No other volunteers have (.+) ticked yet\.$/, function (r) { return '还没有其他义工选了' + zhRole(r) + '。'; }],
  [/^Only roles you serve in, on Sundays you are free, and within the monthly limit of (\d+)\.$/, function (n) { return '只显示您服事的岗位、您有空的主日，并在每月上限 ' + n + ' 次之内。'; }],
  [/^(.+) is not available on (.+) \((.+), (.+)\)\. Tap that day and choose someone else\.$/, function (n, d, r, sv) { return n + ' ' + d + '（' + r + '，' + sv + '）不能服事。请点那一天另选他人。'; }],
  [/^(\d+) (?:person is|people are) not available\.$/, function (n) { return n + ' 人不能服事。'; }],
  [/^(\d+) roles? to check\.$/, function (n) { return '有 ' + n + ' 个岗位要检查。'; }],
  [/^The (.+) roster is not out yet$/, function (m) { return m + '的排班表尚未公布'; }],
  [/^(\d+) slots? needs? someone, and you can do (?:it|them)\.$/, function (n) { return '有 ' + n + ' 个岗位需要人，而您可以服事。'; }],
  [/^Send (.+) their sign-in link$/, function (n) { return '把登录链接发给 ' + n; }],
  [/^(\d+) to confirm\. Tap "I'll be there" so the coordinator knows\.$/, function (n) { return '有 ' + n + ' 个要确认。请点“我会到”让协调员知道。'; }],
  [/^Still needed: (.+)$/, function (x) { return '仍需要：' + x.split(', ').map(function (y) { return zhOf(y); }).join('、'); }],
  [/^You told us your away dates \((.+)\)\. Thank you!$/, function (t) { return '您已告诉我们不在的日子（' + t + '）。谢谢！'; }],
  [/^(.+), Not available, you are on the roster$/, function (d) { return d + '，不能服事，您已在排班表上'; }],
  [/^\. Your account is (.+)$/, function (x) { return '。您的账户' + (x.indexOf('made') === 0 ? '已创建。' : x); }],
  [/^(Liturgist|Praise team|Scripture reader|Usher|AV booth)( \d+)? \((.+)\)$/, function (r, i, x) { return zhOf(r) + (i || '') + '（' + x + '）'; }],
  [/^(Liturgist|Praise team|Scripture reader|Usher|AV booth)( \d+)?, (.+), (.+): (.+)$/, function (r, i, s, d, w) { return zhOf(r) + (i || '') + '，' + s + '，' + d + '：' + w; }],
  [/^(.+), Services?$/, function (d) { return d + '，崇拜'; }],
  [/^(.+), (\d+) of (\d+) roles filled(?:, (.+))?$/, function (d, a, b, x) { return d + '，已安排 ' + a + ' / ' + b + ' 个岗位' + (x ? '，' + x : ''); }],
  [/^(.+), You serve: (.+)$/, function (d, x) { return d + '，您服事：' + x; }],
  [/^Published (.+)\. Volunteers see changes straight away\.$/, function (w) { return '已于' + w + '发布。义工会立即看到更改。'; }],
  [/^(.+), (Everyone available|Not available|Service|Today)$/, function (d, x) { return d + '，' + zhOf(x); }],
  [/^This removes (.+)\. Tap Save anyway to confirm\.$/, function (x) { return '这会移除' + x.replace(/ from /g, '（') .replace(/, /g, '）、') + '）。点“仍然保存”确认。'; }],
  [/^Saved as "(.*)"\. Choose the time again, with am or pm\.$/, function (t) { return '保存为“' + t + '”。请重新选择时间，包括上午或下午。'; }],
  [/^(\d+|--) o'clock$/, function (h) { return h + ' 点'; }],
  [/^(\d+) minutes$/, function (m) { return m + ' 分'; }],
  [/^Advent wreath with (\d) of 4 candles lit$/, function (n) { return '将临期花圈，已点燃 ' + n + ' / 4 支蜡烛'; }],
  [/^Joined (.+)$/, function (d) { return '加入于 ' + d; }],
  [/^Last login (.+)$/, function (d) { return '最后登录：' + d; }],
  [/^(.+) · Not set$/, function (r) { return r + ' · 未设定'; }],
  [/^not available (.+)$/, function (d) { return '不能服事：' + d; }],
  [/^\(Not replied yet: (.+)\)$/, function (n) { return '（尚未回复：' + n + '）'; }],
  [/^Worship Roster - (.+)$/, function (m) { return '崇拜排班表 - ' + m; }],
  [/^Downloaded (.+)\.$/, function (f) { return '已下载 ' + f + '。'; }],
  [/^We sent a reset link to (.+)\. Check your inbox and spam folder\.$/, function (e) { return '我们已寄重设链接到 ' + e + '。请查看收件箱和垃圾邮件。'; }],
  [/^Choose dates from today until the end of (.+)\.$/, function (m) { return '请选择从今天到' + m + '底的日期。'; }],
  [/^Approve (.+)\?$/, function (n) { return '批准 ' + n + '？'; }],
  [/^Temporary password for (.+)$/, function (n) { return n + ' 的临时密码'; }],
  [/^(\d+) (person has|people have) more than (\d+) duties this month\.$/, function (n, x, c) { return n + ' 人这个月超过 ' + c + ' 次服事。'; }],
  [/^(\d+) roles? still needs? a person\.$/, function (n) { return '还有 ' + n + ' 个岗位需要人。'; }],
  [/^Tap a box that says "Not assigned" to choose one\.$/, function () { return '点选写着“未安排”的格子来选人。'; }],
  [/^Your serving for (.+)$/, function (m) { return '您' + m + '的服事'; }],
  [/^No roster for (.+)$/, function (m) { return m + '没有排班表'; }],
  [/^The roster for (.+) is not out yet\.$/, function (m) { return m + '的排班表尚未公布。'; }],
  [/^You told us your away dates \((.+)\)$/, function (x) { return '您已告诉我们不在的日子（' + x + '）'; }],
  [/^(\d+) days?$/, function (n) { return n + ' 天'; }],
  [/^Hi! A reminder from the English congregation roster team\. We are planning the (.+) roster\. Please open the church roster website, tap "Sign in", choose "Volunteer" and type your name\. Then tap the days you are not available\. It takes 30 seconds\. ([\s\S]*?)(?:\n\n\(Not replied yet: (.+)\))?$/, function (m, rest, nr) {
    return '您好！英文堂排班团队提醒：我们正在安排' + m + '的排班表。请打开教会排班网站，点“义工”并输入您的名字，然后点选您不能服事的日子。只需 30 秒。' + (rest ? ' ' + zhOf(rest.trim()) : '') + (nr ? '\n\n（尚未回复：' + nr + '）' : ''); }],
  [/^Hi ([^!]+)! This is your sign-in link for the church roster\. Tap it to see when you serve and to mark the days you are not available\. ([\s\S]+)$/, function (n, rest) {
    return '您好 ' + n + '！这是您的教会排班登录链接。点它可查看您的服事日子，并标记您不能服事的日子。 ' + rest.replace('No password needed. Please keep it to yourself.', '不需要密码。请不要转发给别人。'); }]
];

function zhRole(r) {
  var map = { 'liturgist': '主礼', 'praise team': '敬拜团', 'scripture reader': '读经', 'usher': '招待', 'av booth': '影音控制' };
  return map[String(r).toLowerCase()] || r;
}

// Times inside any text: "7:30 am" -> "上午7:30"
function zhTimes(t) {
  return t.replace(/\b(\d{1,2}):(\d{2})\s?(am|pm)\b/gi, function (x, h, m, ap) { return (ap.toLowerCase() === 'am' ? '上午' : '下午') + h + ':' + m; })
    .replace(/ service\b/gi, ' 崇拜');
}

function zhOf(t) {
  if (t == null) return '';
  var s = String(t), core = s.trim();
  if (!core) return s;
  var out = null;
  if (ZH[core]) out = ZH[core];
  else {
    for (var i = 0; i < ZH_RULES.length && out == null; i++) {
      var m = ZH_RULES[i][0].exec(core);
      if (m) out = ZH_RULES[i][1].apply(null, m.slice(1).map(function (x) { return x == null || x.trim() === core ? x : zhPart(x); }));
    }
  }
  if (out == null) out = zhTimes(core);
  return s.replace(core, function () { return out; });
}

function zhPart(x) { return zhOf(x); }

// Dates and times come out in Chinese
export var ZH_WD = ['日', '一', '二', '三', '四', '五', '六'];

function zhClock(d) { var h = d.getHours(); return (h < 12 ? '上午' : '下午') + ((h % 12) || 12) + ':' + String(d.getMinutes()).padStart(2, '0'); }

function zhMD(d) { return (d.getMonth() + 1) + '月' + d.getDate() + '日'; }

// Chinese dates and times. The PDF and the WhatsApp roster text stay in English (the PDF font has no Chinese letters).
var englishOnly = 0;

export function zhDates() { return curLang === 'zh' && !englishOnly; }

export function inEnglish(fn, self, args) {
  englishOnly++;
  try { return fn.apply(self, args); } finally { englishOnly--; }
}

export var ZH_FMT = {
  formatMonthTitle: function (monthStr) { var p = monthStr.split('-').map(Number); return p[0] + '年' + p[1] + '月'; },
  formatShortSun: function (iso) { var d = parseIso(iso); return zhMD(d) + '（周' + ZH_WD[d.getDay()] + '）'; },
  formatLongDate: function (iso) { var d = parseIso(iso); return d.getFullYear() + '年' + zhMD(d); },
  formatLongDay: function (iso) { var d = parseIso(iso); return zhMD(d) + ' 星期' + ZH_WD[d.getDay()]; },
  shortDate: function (iso) { return zhMD(parseIso(iso)); },
  fmtWhen: function (iso) { if (!iso) return ''; var d = new Date(iso); return isNaN(d.getTime()) ? '' : zhMD(d) + ' ' + zhClock(d); },
  fmtDay: function (iso) { if (!iso) return ''; var d = new Date(iso); return isNaN(d.getTime()) ? '' : d.getFullYear() + '年' + zhMD(d); },
  clockTime: function (d) { return zhClock(new Date(d)); },
  timeAgo: function (iso) {
    if (!iso) return '';
    var s = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
    if (s < 60) return '刚刚';
    if (s < 3600) return Math.round(s / 60) + ' 分钟前';
    if (s < 86400) return Math.round(s / 3600) + ' 小时前';
    return zhMD(new Date(iso));
  }
};

export function zhReminderText(missing) {
  return '您好！英文堂排班团队提醒：我们正在安排' + formatMonthTitle(state.month) + '的排班表。请打开教会排班网站，点“义工”并输入您的名字，然后点选您不能服事的日子。只需 30 秒。' +
    '\n\n谢谢您的服事！' +
    (missing.length ? '\n\n（尚未回复：' + missing.map(function (m) { return m.name; }).join('、') + '）' : '') +
    '\n\n' + window.location.origin + '/';
}

var ZH_ACTIONS = { signup: '创建了账户', login: '登录了', roster_save: '更改了排班表', approve: '批准了', disable: '停用了', enable: '启用了', make_admin: '设为管理员：', remove_admin: '取消管理员：', reset_pw: '重设了密码：', password_change: '更改了自己的密码', profile_edit: '更新了资料', clear_data: '删除了所有教会资料' };

var ZH_ATTRS = ['placeholder', 'aria-label', 'title'];

function translateEl(el) {
  ZH_ATTRS.forEach(function (a) {
    var v = el.getAttribute && el.getAttribute(a);
    if (v && /[A-Za-z]{2,}/.test(v)) { var z = zhOf(v); if (z !== v) el.setAttribute(a, z); }
  });
}

function translateText(n) {
  var p = n.parentNode;
  if (!p || /^(SCRIPT|STYLE)$/.test(p.nodeName)) return;
  var v = n.nodeValue;
  if (!/[A-Za-z]{2,}/.test(v)) return;
  var z = zhOf(v);
  if (z !== v) n.nodeValue = z;
}

export function translateNode(root) {
  if (curLang !== 'zh' || !root) return;
  if (root.nodeType === 3) { translateText(root); return; }
  if (root.nodeType !== 1) return;
  translateEl(root);
  if (root.querySelectorAll) root.querySelectorAll('[placeholder],[aria-label],[title]').forEach(translateEl);
  var w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  var n, list = [];
  while ((n = w.nextNode())) list.push(n);
  list.forEach(translateText);
  if (root === document.body && /[A-Za-z]{3,}/.test(document.title)) document.title = zhOf(document.title);
}

function setLangButtons() {
  document.querySelectorAll('.lang-btn').forEach(function (b) { b.setAttribute('aria-pressed', String(b.getAttribute('data-lang') === curLang)); });
  document.documentElement.lang = curLang === 'zh' ? 'zh-Hans' : 'en';
}

export function init13() {
  curLang = (function () { try { return localStorage.getItem(LANG_KEY) || 'en'; } catch (e) { return 'en'; } })();
  Object.keys(ZH2).forEach(function (k) { if (!ZH[k]) ZH[k] = ZH2[k]; });
  if (curLang === 'zh') {
    Object.keys(ZH_ACTIONS).forEach(function (k) { ACTION_WORDS[k] = ZH_ACTIONS[k]; });
  }
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-lang]');
    if (!b) return;
    var l = b.getAttribute('data-lang');
    if (l === curLang) return;
    try { localStorage.setItem(LANG_KEY, l); } catch (err) {}
    window.location.reload();
  });
  setLangButtons();
  if (curLang === 'zh') {
    new MutationObserver(function (muts) {
      muts.forEach(function (m) {
        if (m.type === 'childList') m.addedNodes.forEach(translateNode);
        else if (m.type === 'characterData') translateText(m.target);
        else if (m.type === 'attributes') translateEl(m.target);
      });
    }).observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ZH_ATTRS });
  }
}
