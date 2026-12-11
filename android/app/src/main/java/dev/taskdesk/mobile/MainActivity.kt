package dev.taskdesk.mobile

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.viewModels
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.consumeWindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import android.net.Uri
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.List
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material3.Badge
import androidx.compose.material3.BadgedBox
import androidx.compose.material3.Icon
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.NavigationRail
import androidx.compose.material3.NavigationRailItem
import androidx.compose.ui.graphics.vector.ImageVector
import dev.taskdesk.mobile.ui.readablePage
import androidx.compose.material3.Scaffold
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.remember
import dev.taskdesk.mobile.api.Api
import dev.taskdesk.mobile.ui.MediaLoader
import dev.taskdesk.mobile.ui.LocalMedia
import dev.taskdesk.mobile.ui.ReplyActions
import dev.taskdesk.mobile.ui.SettingsActions
import dev.taskdesk.mobile.ui.SettingsScreen
import dev.taskdesk.mobile.ui.TodoActions
import dev.taskdesk.mobile.ui.TodosScreen
import kotlinx.coroutines.delay
import dev.taskdesk.mobile.push.Push
import dev.taskdesk.mobile.ui.CardActions
import dev.taskdesk.mobile.ui.ChatScreen
import dev.taskdesk.mobile.ui.LocalPalette
import dev.taskdesk.mobile.ui.NewTaskScreen
import dev.taskdesk.mobile.ui.TaskActions
import dev.taskdesk.mobile.ui.PairScreen
import dev.taskdesk.mobile.ui.TaskListScreen
import dev.taskdesk.mobile.ui.TaskdeskTheme

class MainActivity : ComponentActivity() {
    companion object {
        const val EXTRA_TASK = "taskId"
        const val EXTRA_OPEN = "open"
        const val EXTRA_GRANT = "grant"
    }

    private val store: Store by viewModels()
    /** The shortcuts of a hardware keyboard, handled by the screen while it is shown (Wide.kt `Shortcuts`). */
    private var onShortcut: ((Shortcuts.Key) -> Boolean)? = null
    /** Settings › Protected or Your computer, opened from Settings or a request's notification. */
    private val subpage = kotlinx.coroutines.flow.MutableStateFlow<String?>(null)
    /** Android's "may Taskdesk read this one SMS?" screen (SMS User Consent). */
    private val smsConsent = registerForActivityResult(androidx.activity.result.contract.ActivityResultContracts.StartActivityForResult()) { r ->
        dev.taskdesk.mobile.vault.SmsConsent.result(r.resultCode, r.data)
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        I18n.init(this) // the app's language before the first frame (I18n.kt)
        enableEdgeToEdge()
        handle(intent)
        Push.register(this)
        askForNotifications()
        setContent {
            TaskdeskTheme {
                val pairing by store.pairing.collectAsState()
                val tasks by store.tasks.collectAsState()
                val archiveMore by store.archiveMore.collectAsState()
                val loaded by store.loaded.collectAsState()
                val error by store.error.collectAsState()
                val segment by store.segment.collectAsState()
                val open by store.openTask.collectAsState()
                val events by store.events.collectAsState()
                val chatLoaded by store.chatLoaded.collectAsState()
                val chatLoadError by store.chatLoadError.collectAsState()
                val sending by store.sending.collectAsState()
                val toast by store.toast.collectAsState()
                val folders by store.folders.collectAsState()
                val places by store.places.collectAsState()
                val models by store.models.collectAsState()
                val offline by store.offline.collectAsState()
                val me by store.me.collectAsState()
                // The person's language from the server: the same setting the web uses.
                LaunchedEffect(me?.language) { me?.language?.let { I18n.set(this@MainActivity, it); TaskdeskApp.createChannels(this@MainActivity) } }
                val who by store.who.collectAsState()
                val tab by store.tab.collectAsState()
                val hasBrowser by store.hasBrowser.collectAsState()
                /** The live view over everything (a card's sign-in page or the chat's globe); "" = what is open. */
                var liveUrl by rememberSaveable { mutableStateOf<String?>(null) }
                val todos by store.todos.collectAsState()
                val handingTodo by store.handingTodo.collectAsState()
                val issues by store.issues.collectAsState()
                val issueView by store.issueView.collectAsState()
                val startingAgent by store.startingAgent.collectAsState()
                val bots by store.bots.collectAsState()
                val hiddenRows by store.hidden.collectAsState()
                val refreshing by store.refreshing.collectAsState()
                val updating by store.updating.collectAsState()
                val accounts by store.accounts.collectAsState()
                val providers by store.providers.collectAsState()
                val usageRefreshing by store.usageRefreshing.collectAsState()
                val shared by store.shared.collectAsState()
                val sharePick by store.sharePick.collectAsState()
                val sharedInto by store.sharedInto.collectAsState()
                val autoNext by store.autoNext.collectAsState()
                val sub by subpage.collectAsState()
                val bugSheet by store.bugSheet.collectAsState()
                val bugReports by store.bugReports.collectAsState()
                val bugAsk by store.bugAsk.collectAsState()
                val headsUp by store.headsUp.collectAsState()
                val people by store.people.collectAsState()
                val brokenLogins by store.brokenLogins.collectAsState()
                val loginReturn by store.loginReturn.collectAsState()
                /** The account switcher: "limit" or "login" from a task's limit row, "settings" from Settings. */
                var accountSwitch by rememberSaveable { mutableStateOf<String?>(null) }
                // Report a bug: the screenshot of what is on screen now, then the sheet (the sheet itself is not in it).
                LaunchedEffect(bugAsk) {
                    val ask = bugAsk ?: return@LaunchedEffect
                    val shot = Screenshot.capture(this@MainActivity)?.let { b -> Screenshot.jpeg(b).also { b.recycle() } }
                    store.openBugReport(ask, shot)
                }
                val vaultPage by store.vault.page.collectAsState()
                val macPage by store.vault.mac.collectAsState()
                // While a request for an SMS code is open and the app is in front, listen for the next SMS (Android asks first).
                val smsOpen = vaultPage?.sms?.any { it.state == "pending" } == true
                LaunchedEffect(smsOpen) { if (smsOpen) dev.taskdesk.mobile.vault.SmsConsent.listen(this@MainActivity, smsConsent) }
                LaunchedEffect(sub) { store.vault.openPage(sub != null) }
                // Codes, requests and keys stay out of screenshots and the recent-apps view.
                val secret = sub != null || store.vault.pending(vaultPage).isNotEmpty()
                LaunchedEffect(secret) {
                    if (secret) window.addFlags(android.view.WindowManager.LayoutParams.FLAG_SECURE)
                    else window.clearFlags(android.view.WindowManager.LayoutParams.FLAG_SECURE)
                }
                var newTask by rememberSaveable { mutableStateOf(false) }
                // A page of a task's preview: beside the chat when the window has room (a foldable, two screens, a
                // tablet: ui/Beside.kt), else full screen over the chat.
                // Kept across folding and unfolding (the activity starts again), so the page stays open.
                var preview by rememberSaveable(stateSaver = dev.taskdesk.mobile.ui.PreviewRefSaver) { mutableStateOf<dev.taskdesk.mobile.api.TaskItem.PreviewRef?>(null) }
                val split = dev.taskdesk.mobile.ui.rememberSplit()
                // Another task, or no task: the preview closes.
                var previewFor by rememberSaveable { mutableStateOf(open) }
                if (open != previewFor) { previewFor = open; preview = null }
                var usageReport by rememberSaveable { mutableStateOf(false) }
                var addAccount by rememberSaveable { mutableStateOf(false) }
                var notifications by rememberSaveable { mutableStateOf(false) }
                // Something shared from another app: "Share to…" first (below), then New task opens with it when picked.
                LaunchedEffect(shared) { if (shared != null && pairing != null) { store.loadNewTask(); newTask = true } }
                LaunchedEffect(sharePick) { if (sharePick != null && pairing != null) store.setTab(Store.Tab.TASKS) }
                // A new task that did not start (like the iPhone): its text and files go back into New task on a tap.
                val notStarted by store.notStarted.collectAsState()
                notStarted?.let { ns ->
                    androidx.compose.material3.AlertDialog(
                        onDismissRequest = { store.keptDraft = ns.draft; store.notStarted.value = null },
                        title = { Text(tr("Not started")) },
                        text = { Text(ns.why) },
                        confirmButton = { TextButton(onClick = { store.notStarted.value = null; store.shared.value = ns.draft }) { Text(tr("Open New task")) } },
                        dismissButton = { TextButton(onClick = { store.keptDraft = ns.draft; store.notStarted.value = null }) { Text(tr("Later")) } },
                    )
                }
                // A wide window (a tablet, an opened foldable, a phone turned): rail, list and chat side by side (Wide.kt).
                val frame = dev.taskdesk.mobile.ui.isWideWindow() && pairing != null
                val fullWidthDefault by Wide.fullWidth(this@MainActivity).collectAsState()
                // "Chat full width": the list hidden beside an open task; kept across a fold, an unfold or a turn.
                var listHidden by rememberSaveable { mutableStateOf(false) }
                var openBefore by rememberSaveable { mutableStateOf(open) }
                LaunchedEffect(open) {
                    // A task opened from elsewhere (a notification, a to-do) shows beside the list.
                    if (frame && open != null && open != openBefore && tab != Store.Tab.TASKS) store.setTab(Store.Tab.TASKS)
                    listHidden = Wide.listHidden(listHidden, openBefore, open, fullWidthDefault)
                    openBefore = open
                }
                var replyFocus by remember { mutableStateOf(0) }
                // The tabs, for the bottom bar (narrow) or the rail (wide) and Ctrl+1…4.
                // On a shared server only what waits for me (a teammate's tasks and Bots that ask others are not counted).
                val needs = TeamRule.needsMe(tasks, Viewer.of(me)).size
                // To-dos: the board (IssuesScreen) when this Taskdesk has it for the phone (GET /api/issues answers), else the plain list.
                val todosTab = if (issues != null) Store.Tab.ISSUES else Store.Tab.TODOS
                val navTabs = listOfNotNull(
                    NavTab(tr("Tasks"), Icons.AutoMirrored.Filled.List, tab == Store.Tab.TASKS, needs) { store.setTab(Store.Tab.TASKS) },
                    // The plain list counts its open to-dos (the iPhone's badge); the board has none.
                    NavTab(tr("To-dos"), Icons.Filled.CheckCircle, tab == Store.Tab.TODOS || tab == Store.Tab.ISSUES,
                        if (issues != null) 0 else TodoRules.entries(todos.todos, tasks, me?.person).size) { store.setTab(todosTab) },
                    if (hasBrowser) NavTab(tr("Browser"), dev.taskdesk.mobile.ui.Glyphs.Globe, tab == Store.Tab.BROWSER) { store.setTab(Store.Tab.BROWSER) } else null,
                    NavTab(tr("Settings"), Icons.Filled.Settings, tab == Store.Tab.SETTINGS, alert = brokenLogins > 0) { store.setTab(Store.Tab.SETTINGS) },
                )
                // A hardware keyboard (Wide.kt `Shortcuts`; the iPad's keys with Ctrl for ⌘).
                val onKey by androidx.compose.runtime.rememberUpdatedState<(Shortcuts.Key) -> Boolean> { k ->
                    if (pairing == null) false else when (k) {
                        is Shortcuts.Key.Tab -> navTabs.getOrNull(k.index)?.let { t ->
                            // On one page the chat covers the tabs: it closes first.
                            if (!frame) { store.open(null); newTask = false }
                            t.go(); true
                        } ?: false
                        Shortcuts.Key.NewTask -> { store.setTab(Store.Tab.TASKS); store.loadNewTask(); newTask = true; true }
                        Shortcuts.Key.Refresh -> { store.refresh(); if (open != null && !newTask) replyFocus++; true }
                        Shortcuts.Key.Back -> { onBackPressedDispatcher.onBackPressed(); true }
                        Shortcuts.Key.ToggleList -> if (frame && (open != null || newTask)) { listHidden = !listHidden; true } else false
                        Shortcuts.Key.Archive -> open?.takeIf { !newTask }?.let { id ->
                            if (tasks.firstOrNull { it.id == id }?.status == "archived") store.unarchive(id) else store.archive(id); true
                        } ?: false
                    }
                }
                androidx.compose.runtime.DisposableEffect(Unit) {
                    onShortcut = { k -> onKey(k) }
                    onDispose { onShortcut = null }
                }
                // The task list; with a `pick` it is "Share to…" (a row or Bot takes the share, New task on top).
                val taskListFor: @Composable (dev.taskdesk.mobile.ui.ListPick?) -> Unit = { pick ->
                    TaskListScreen(
                        tasks, loaded, error, segment, store::setSegment,
                        onOpen = { id -> newTask = false; if (pick != null) store.shareInto(id) else store.open(id) },
                        onNew = { if (pick != null) store.shareToNew() else { store.loadNewTask(); newTask = true } },
                        workingChip = me?.workingChip == true, offline = offline, bots = bots,
                        viewer = Viewer.of(me), who = who, onWho = store::setWho, people = people,
                        hidden = hiddenRows, updating = updating, refreshing = refreshing,
                        onRefresh = store::pullRefresh, onRowAction = store::listAction, onPin = store::setPin, onSeen = store::markSeen,
                        archiveMore = archiveMore, onArchiveMore = store::loadArchive,
                        pick = pick,
                    )
                }
                val taskList: @Composable () -> Unit = { taskListFor(null) }
                val media = remember(pairing) { MediaLoader(pairing?.let { Api(it) }, cacheDir) }
                val voiceOn = me?.micShown != false
                val names = providers.associate { it.id to it.name.ifBlank { it.id } }
                // Every link of a message follows Settings › Behavior › Open links (LinkOpening), like the iPhone's root openURL.
                val links = remember { object : androidx.compose.ui.platform.UriHandler { override fun openUri(uri: String) = LinkOpening.open(this@MainActivity, uri) } }
                CompositionLocalProvider(LocalMedia provides media, androidx.compose.ui.platform.LocalUriHandler provides links) {
                dev.taskdesk.mobile.ui.WideFrame(
                    on = frame,
                    rail = {
                        NavigationRail(containerColor = LocalPalette.current.bg) {
                            navTabs.forEach { t -> NavigationRailItem(selected = t.selected, onClick = t.go, icon = { t.Icon() }, label = { Text(t.label) }) }
                        }
                    },
                    // A preview beside the chat takes the list's place (the iPhone's browser beside the chat does the same).
                    // "Share to…" is the list itself: on a wide window it takes the whole width, not a second list beside it.
                    showList = tab == Store.Tab.TASKS && !(sharePick != null && pairing != null) && !(listHidden && (open != null || newTask)) && !(split != null && preview != null && open != null),
                    list = { CompositionLocalProvider(dev.taskdesk.mobile.ui.LocalOpenTask provides open) { taskList() } },
                ) {
                    when {
                        pairing == null -> {
                            val joining by store.joining.collectAsState()
                            val joinError by store.joinError.collectAsState()
                            PairScreen(onPair = store::pair, onDemo = store::tryDemo, joining = joining, joinError = joinError)
                        }
                        preview != null && pairing != null && (split == null || open == null) ->
                            dev.taskdesk.mobile.ui.PreviewScreen(preview!!, pairing!!.takeUnless { it.isDemo }?.let { Api(it) }, pairing!!.isDemo) { preview = null }
                        liveUrl != null -> dev.taskdesk.mobile.ui.LiveBrowserScreen(Api(pairing!!), pairing!!.isDemo, liveUrl!!.ifEmpty { null }) { liveUrl = null }
                        bugSheet != null -> {
                            BackHandler { store.closeBugReport() }
                            dev.taskdesk.mobile.ui.BugReportScreen(
                                bugSheet!!, sending, error, offline,
                                onBack = store::closeBugReport,
                                onPreview = store::previewBug,
                                onSend = store::sendBug,
                                onGithub = store::bugToGithub,
                                repo = bugReports?.repo,
                                github = bugReports?.github,
                            )
                        }
                        addAccount && pairing != null -> {
                            BackHandler { addAccount = false }
                            dev.taskdesk.mobile.ui.AddAccountScreen(Api(pairing!!), shared = me?.multiplayer == true, adds = me?.let { it.addsAccounts ?: it.multiplayer } == true, onChanged = { store.loadUsage() }, onBack = { addAccount = false })
                        }
                        notifications && pairing != null -> {
                            BackHandler { notifications = false }
                            dev.taskdesk.mobile.ui.NotificationsScreen(demo = pairing!!.isDemo) { notifications = false }
                        }
                        accountSwitch != null && pairing != null -> {
                            BackHandler { accountSwitch = null }
                            dev.taskdesk.mobile.ui.AccountSwitchScreen(
                                Api(pairing!!), login = when (accountSwitch) { "login" -> true; "limit" -> false; else -> null }, offline = offline,
                                onSwitched = { store.refresh(); store.loadUsage() }, onBack = { accountSwitch = null },
                            )
                        }
                        usageReport && pairing != null -> {
                            BackHandler { usageReport = false }
                            dev.taskdesk.mobile.ui.UsageReportScreen(
                                load = { d -> Api(pairing!!).usage(d) },
                                onBack = { usageReport = false },
                                onOpenTask = { tid -> usageReport = false; store.setTab(Store.Tab.TASKS); store.open(tid) },
                            )
                        }
                        sub != null -> {
                            BackHandler { subpage.value = null }
                            if (sub == "mac") dev.taskdesk.mobile.ui.ComputerScreen(store.vault) { subpage.value = null }
                            else if (sub == "devices") dev.taskdesk.mobile.ui.DevicesScreen(Api(pairing!!), me) { subpage.value = null }
                            else if (sub == "server") dev.taskdesk.mobile.ui.ServerPage(Api(pairing!!), pairing!!, me, offline, onDisconnect = { subpage.value = null; store.unpair() }) { subpage.value = null }
                            else if (sub == "connectors") dev.taskdesk.mobile.ui.ConnectorsScreen(Api(pairing!!), loginReturn, offline, onBroken = { store.brokenLogins.value = it }) { subpage.value = null }
                            else dev.taskdesk.mobile.ui.ProtectedScreen(store.vault) { subpage.value = null }
                        }
                        // "Share to…": what another app shared, for New task or any session I may write into (like
                        // WhatsApp's chat picker): the task list with its views, the Bots and Mine or Everyone.
                        sharePick != null && pairing != null -> {
                            BackHandler { store.sharePick.value = null }
                            taskListFor(dev.taskdesk.mobile.ui.sharePick(sharePick!!) { store.sharePick.value = null })
                        }
                        // On a wide window the new task and the chat take the right column, beside the list (Tasks only).
                        newTask && (!frame || tab == Store.Tab.TASKS) -> {
                            val close = { newTask = false; store.shared.value = null }
                            BackHandler { close() }
                            NewTaskScreen(
                                folders, places, models, names, sending, error, offline, voiceOn, shared,
                                incognitoOn = me?.incognito == true,
                                onBack = close,
                                onDictate = store::dictate,
                                onStart = { n -> store.newTask(n.prompt, n.cwd, n.place, n.provider, n.modelId, n.files, n.voice, n.incognito) { newTask = false } },
                                onOpenTask = { tid -> close(); store.refresh(); store.open(tid) },
                            )
                        }
                        open != null && (!frame || tab == Store.Tab.TASKS) -> {
                            val id = open!!
                            BackHandler { store.open(null) }
                            val chat: @Composable () -> Unit = {
                                ChatScreen(
                                    tasks.firstOrNull { it.id == id }, events, sending, error,
                                    chatLoaded = chatLoaded,
                                    loadError = chatLoadError,
                                    onRetryLoad = store::reloadChat,
                                    sharedIn = sharedInto?.takeIf { it.first == id }?.second,
                                    onSharedTaken = { store.sharedInto.value = null },
                                    cards = cardActions(id) { u -> liveUrl = u.orEmpty() },
                                    openBrowser = if (hasBrowser) ({ liveUrl = "" }) else null,
                                    openPreview = { pv -> preview = pv },
                                    // With room beside the chat a page the agent opens shows there at once; else a banner offers it.
                                    previewBeside = split != null,
                                    me = me?.person,
                                    botSheet = { close ->
                                        androidx.compose.runtime.LaunchedEffect(id) { store.loadBots() }
                                        tasks.firstOrNull { it.id == id }?.let { t ->
                                            dev.taskdesk.mobile.ui.BotSheet(t, bots.firstOrNull { it.id == id }, offline,
                                                run = { name, body, done -> store.botAction(id, name, body, done) }, onDismiss = close)
                                        }
                                    },
                                    nameOf = { pid -> PeopleRules.name(pid, people) },
                                    owner = tasks.firstOrNull { it.id == id }?.let { PeopleRules.teammate(it, Viewer.of(me), people) },
                                    onAccounts = { login -> accountSwitch = if (login) "login" else "limit" },
                                    actions = TaskActions(
                                        later = { store.remind(id, it) },
                                        archive = { store.archive(id) },
                                        unarchive = { store.unarchive(id) },
                                        stop = { store.stop(id) },
                                        resume = { store.resume(id) },
                                        rename = { store.rename(id, it) },
                                        model = { prov, m -> store.setModel(id, prov, m) },
                                        loadModels = store::loadModels,
                                        reportBug = { store.askBugReport(id) },
                                        priority = { on, minutes -> store.setPriority(id, on, minutes) },
                                        startNow = { store.startNow(id) },
                                        act = { name, body, done -> store.act(id, name, body, done) },
                                        loadPlaces = store::loadPlaces,
                                    ),
                                    places = places,
                                    bot = bots.firstOrNull { it.id == id && it.channel == null },
                                    reply = ReplyActions(
                                        send = { text, askId, files, voice, failed -> store.reply(text, askId, files, voice, failed) },
                                        dictate = store::dictate,
                                    ),
                                    offline = offline,
                                    voiceOn = voiceOn,
                                    models = models,
                                    providerNames = names,
                                    onBack = { store.open(null) },
                                    wide = if (frame) dev.taskdesk.mobile.ui.WideToggle(listHidden) { listHidden = !listHidden } else null,
                                    replyFocus = replyFocus,
                                    approvals = {
                                        val mine = store.vault.pending(vaultPage).filter { it.taskId == id }
                                        dev.taskdesk.mobile.ui.ApprovalsCard(mine, onShow = store.vault::show)
                                    },
                                )
                            }
                            val pv = preview
                            if (split != null && pv != null && pairing != null) {
                                dev.taskdesk.mobile.ui.BesideLayout(split, chat) {
                                    // key: another page starts its own WebView.
                                    androidx.compose.runtime.key(pv.url, pv.at) {
                                        dev.taskdesk.mobile.ui.PreviewScreen(pv, pairing!!.takeUnless { it.isDemo }?.let { Api(it) }, pairing!!.isDemo, beside = true) { preview = null }
                                    }
                                }
                            } else chat()
                        }
                        else -> Scaffold(
                            containerColor = LocalPalette.current.bg,
                            bottomBar = {
                                // A wide window has the rail instead (WideFrame).
                                if (!frame) NavigationBar(containerColor = LocalPalette.current.bg) {
                                    navTabs.forEach { t -> NavigationBarItem(selected = t.selected, onClick = t.go, icon = { t.Icon() }, label = { Text(t.label) }) }
                                }
                            },
                        ) { pad ->
                            Box(Modifier.padding(bottom = pad.calculateBottomPadding()).consumeWindowInsets(androidx.compose.foundation.layout.PaddingValues(bottom = pad.calculateBottomPadding()))
                                .readablePage(frame && tab in setOf(Store.Tab.TODOS, Store.Tab.SETTINGS))) {
                                when (if (tab == Store.Tab.TODOS && issues != null) Store.Tab.ISSUES else tab) {
                                    // Wide: the list is in its column; the right one waits for a task.
                                    Store.Tab.TASKS -> if (frame) dev.taskdesk.mobile.ui.NoTaskOpen() else taskList()
                                    Store.Tab.TODOS -> TodosScreen(
                                        TodoRules.entries(todos.todos, tasks, me?.person), todos.groups, offline, error,
                                        TodoActions(
                                            save = { tid, text, notes, group, due, remind -> if (tid == null) store.addTodo(text, notes, group, due, remind) else store.editTodo(tid, text, notes, group, due, remind) },
                                            tick = { e -> if (e.ownId != null) store.setTodoDone(e.ownId, true) else if (e.taskId != null && e.index != null) store.action(e.taskId, "todo", mapOf("index" to e.index, "done" to true)) },
                                            delete = store::deleteTodo,
                                            openTask = { tid -> store.setTab(Store.Tab.TASKS); store.open(tid) },
                                            handOff = store::todoToAgent,
                                            untick = { d -> if (d.ownId != null) store.setTodoDone(d.ownId, false) else if (d.taskId != null && d.index != null) store.action(d.taskId, "todo", mapOf("index" to d.index, "done" to false)) },
                                            addGroup = store::addTodoGroup,
                                            removeGroup = { store.deleteTodoGroup(it) },
                                        ),
                                        agentStatus = { id -> tasks.firstOrNull { it.id == id }?.status },
                                        handing = handingTodo,
                                        done = { f -> TodoRules.done(todos.todos, tasks, me?.person, f) },
                                    )
                                    Store.Tab.ISSUES -> issues?.let { list ->
                                        dev.taskdesk.mobile.ui.IssuesScreen(
                                            list, tasks, issueView, offline, startingAgent,
                                            dev.taskdesk.mobile.ui.IssueActions(
                                                view = store::setIssueView,
                                                edit = { i, f -> store.editIssue(i, f) },
                                                done = store::issueDone,
                                                add = store::addIssue,
                                                startAgent = { i -> store.startAgent(i) },
                                                openTask = { tid -> store.setTab(Store.Tab.TASKS); store.open(tid) },
                                                refresh = store::loadIssues,
                                            ),
                                        )
                                    }
                                    // The live view holds a connection to the server browser only while its tab is open.
                                    Store.Tab.BROWSER -> dev.taskdesk.mobile.ui.LiveBrowserScreen(Api(pairing!!), pairing!!.isDemo, null) { store.setTab(Store.Tab.TASKS) }
                                    Store.Tab.SETTINGS -> SettingsScreen(
                                        me, autoNext, accounts, providers, pairing!!.baseUrl, offline, usageRefreshing,
                                        SettingsActions(
                                            autoNext = store::setAutoNext,
                                            workingChip = store::setWorkingChip,
                                            voice = store::setVoice,
                                            refreshUsage = { store.loadUsage(refresh = true) },
                                            unpair = store::unpair,
                                            reportBug = { store.askBugReport(null) },
                                            bugOffers = store::setBugOffers,
                                            openTask = store::openNew,
                                            protected = if (pairing?.isDemo == true) null else ({ subpage.value = "vault" }),
                                            usageReport = { usageReport = true },
                                            notifications = { notifications = true },
                                            addAccount = if (pairing?.isDemo != true && me?.let { it.addsAccounts ?: it.multiplayer } == true) ({ addAccount = true }) else null,
                                            devices = { subpage.value = "devices" },
                                            loadUsage = { store.loadUsage() },
                                            connectors = if (me?.multiplayer == true || pairing?.isDemo == true) ({ subpage.value = "connectors" }) else null,
                                            brokenLogins = brokenLogins,
                                            switchAccount = if (accounts.isNotEmpty()) ({ accountSwitch = "settings" }) else null,
                                            computer = if (pairing?.isDemo != true && macPage?.side == "server" && macPage?.paired != null || vaultPage?.mac != null) ({ subpage.value = "mac" }) else null,
                                            server = if (pairing?.isDemo == true) null else ({ subpage.value = "server" }),
                                            loadServer = if (pairing?.isDemo == true) null else ({ dev.taskdesk.mobile.ui.loadServer(Api(pairing!!), dev.taskdesk.mobile.ui.appBuild(this@MainActivity), dev.taskdesk.mobile.ui.appVersionName(this@MainActivity)) }),
                                            loadCare = if (pairing?.isDemo == true) null else ({ Api(pairing!!).care() }),
                                            setCare = if (pairing?.isDemo == true) null else ({ body -> Api(pairing!!).setCare(body) }),
                                            openUrl = { url -> LinkOpening.open(this@MainActivity, url) },
                                        ),
                                        bugReports = bugReports,
                                        pairing = pairing,
                                        computerOnline = macPage?.online,
                                    )
                                }
                            }
                        }
                    }
                    if (pairing != null) dev.taskdesk.mobile.ui.ApprovalPopup(store.vault)
                    // A priority task entered Needs you while its chat is not open: the banner at the top.
                    headsUp?.let { t ->
                        if (pairing != null && liveUrl == null) dev.taskdesk.mobile.ui.PriorityBanner(
                            t, Modifier.align(Alignment.TopCenter),
                            onOpen = { newTask = false; subpage.value = null; usageReport = false; notifications = false; store.setTab(Store.Tab.TASKS); store.open(t.id) },
                            onLater = store::laterHeadsUp,
                        )
                    }
                    toast?.let { t -> ToastBar(t, Modifier.align(Alignment.BottomCenter), onNext = { n -> store.toast.value = null; store.open(n) }, onDone = { if (store.toast.value === t) store.toast.value = null }) }
                }
                }
            }
        }
    }

    private fun cardActions(id: String, openBrowser: (String?) -> Unit) = CardActions(
        pick = store::pick,
        explain = store::explain,
        remindOption = { card, i -> store.remindFrom(id, mapOf("askId" to card.id, "option" to i)) },
        remindStep = { i -> store.remindFrom(id, mapOf("step" to i)) },
        run = store::runCommand,
        next = store::next,
        todo = store::todo,
        archive = { store.archive(id) },
        openUrl = { url -> LinkOpening.open(this, url) },
        openBrowser = openBrowser,
        answer = store::answer,
    )

    /** Ctrl shortcuts reach the screen before any text field (Ctrl+Enter is the reply box's own, Composer.kt). */
    override fun dispatchKeyEvent(event: android.view.KeyEvent): Boolean {
        if (event.action == android.view.KeyEvent.ACTION_DOWN && event.repeatCount == 0) {
            val k = Shortcuts.of(event.keyCode, event.isCtrlPressed, event.isShiftPressed, event.isAltPressed, event.isMetaPressed)
            if (k != null && onShortcut?.invoke(k) == true) return true
        }
        return super.dispatchKeyEvent(event)
    }

    /** Android's keyboard shortcuts list (Meta+/), like holding ⌘ on the iPad. */
    override fun onProvideKeyboardShortcuts(data: MutableList<android.view.KeyboardShortcutGroup>, menu: android.view.Menu?, deviceId: Int) {
        super.onProvideKeyboardShortcuts(data, menu, deviceId)
        data.add(android.view.KeyboardShortcutGroup("Taskdesk", Shortcuts.listed.map { (label, key, mods) -> android.view.KeyboardShortcutInfo(label, key, mods) }))
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        handle(intent)
    }

    override fun onStart() {
        super.onStart()
        store.start()
    }

    override fun onResume() {
        super.onResume()
        dev.taskdesk.mobile.secure.Auth.attach(this)
    }

    override fun onPause() {
        super.onPause()
        dev.taskdesk.mobile.secure.Auth.detach(this)
    }

    override fun onStop() {
        super.onStop()
        store.stop()
    }

    /** A pairing link from the camera, a tap on a notification (its task), or text and files shared from another app. */
    private fun handle(intent: Intent?) {
        when (intent?.action) {
            Intent.ACTION_SEND, Intent.ACTION_SEND_MULTIPLE -> {
                val text = listOfNotNull(intent.getStringExtra(Intent.EXTRA_SUBJECT), intent.getStringExtra(Intent.EXTRA_TEXT)).joinToString("\n")
                val uris: List<Uri> = if (intent.action == Intent.ACTION_SEND_MULTIPLE) {
                    @Suppress("DEPRECATION") intent.getParcelableArrayListExtra<Uri>(Intent.EXTRA_STREAM).orEmpty()
                } else {
                    @Suppress("DEPRECATION") listOfNotNull(intent.getParcelableExtra<Uri>(Intent.EXTRA_STREAM))
                }
                if (text.isNotBlank() || uris.isNotEmpty()) {
                    // The files' names now, while the share's read grant is surely there ("Share to…", chips, upload).
                    FileNames.remember(this, uris)
                    store.share(Store.Shared(text, uris))
                    if (store.pairing.value == null) Toast.makeText(this, tr("Connect this phone to your Taskdesk first."), Toast.LENGTH_LONG).show()
                }
                return
            }
        }
        val data = intent?.dataString
        if (data != null && data.startsWith("taskdesk://pair")) {
            val ok = store.pair(data)
            Toast.makeText(this, if (ok) tr("Connected.") else tr("Not a connection link of a Taskdesk on your tailnet."), Toast.LENGTH_LONG).show()
        }
        // A Taskdesk network join code (Settings › Taskdesk network › Add a phone): the pairing screen shows the progress.
        // Show the error in the pairing screen (or in-app ToastBar when already paired) instead of a system Toast,
        // which Android truncates after two lines (#1358).
        if (data != null && data.startsWith("taskdesk://join")) {
            if (!store.pair(data)) {
                val msg = Pairing.joinLinkError(data)
                if (store.pairing.value == null) store.joinError.value = msg
                else store.toast.value = Store.Toast(msg)
            }
        }
        // A connector's sign-in page is done (server googlesignin.ts / oauthcallback: taskdesk://logins?connectorLogin=…&ok=1
        // or &error=…): bringing the app back closed the in-app tab; the Connectors page says how it went.
        if (data != null && data.startsWith("taskdesk://logins")) {
            val u = Uri.parse(data)
            store.loginReturn.value = Store.LoginReturn(u.getQueryParameter("connectorLogin") ?: tr("Connector"), u.getQueryParameter("ok") == "1", u.getQueryParameter("error"))
            subpage.value = "connectors"
            store.loadTeam()
        }
        intent?.getStringExtra(EXTRA_TASK)?.let { store.open(it) }
        // A protected request's notification (push.ts `open: vault|mac`, `grant`): its page, the request in front.
        when (intent?.getStringExtra(EXTRA_OPEN)) {
            "vault", "mac" -> {
                subpage.value = intent.getStringExtra(EXTRA_OPEN)
                store.vault.refresh()
                intent.getStringExtra(EXTRA_GRANT)?.let { g -> store.vault.showGrant(g) }
            }
            // A to-do reminder (push.ts `notifyTodo`, `open: todos`): the to-do list (Issues on a server that has them).
            "todos" -> store.openTodos()
        }
    }

    private fun askForNotifications() {
        if (!TaskdeskApp.pushBuilt || Build.VERSION.SDK_INT < 33) return
        if (checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 1)
        }
    }
}

/** A tab of the bottom bar (narrow) or the rail (wide); `badge`: the count of tasks that need me. */
private class NavTab(val label: String, val icon: ImageVector, val selected: Boolean, val badge: Int = 0, val alert: Boolean = false, val go: () -> Unit) {
    @Composable fun Icon() = BadgedBox(badge = { if (alert) Badge { Text("!") } else if (badge > 0) Badge { Text("$badge") } }) { Icon(icon, null) }
}

/** What just happened, for 6 s, with Undo (where the action has one) and Next task (the oldest in Needs you). */
@Composable
private fun ToastBar(t: Store.Toast, modifier: Modifier, onNext: (String) -> Unit, onDone: () -> Unit) {
    val p = LocalPalette.current
    LaunchedEffect(t.at) { delay(6_000); onDone() }
    Row(
        modifier.navigationBarsPadding().padding(start = 16.dp, end = 16.dp, bottom = 84.dp).fillMaxWidth()
            .heightIn(min = 52.dp).background(p.ink, RoundedCornerShape(12.dp)).padding(start = 16.dp, end = 4.dp, top = 4.dp, bottom = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(t.text, color = p.onInk, modifier = Modifier.weight(1f))
        t.undo?.let { u -> TextButton(onClick = { u(); onDone() }) { Text(tr("Undo"), color = p.onInk) } }
        t.next?.let { n -> TextButton(onClick = { onNext(n) }) { Text(tr("Next task"), color = p.onInk) } }
    }
}
