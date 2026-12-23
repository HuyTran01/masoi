import { Language, PropType } from '../types/game';

export interface UITranslationSchema {
  changeProfile: string;
  bottomControlHint: string;

  // Playing HUD Top Bar
  nightPhaseTitle: (round: number) => string;
  dayDiscussTitle: (round: number) => string;
  dayVoteTitle: (round: number) => string;
  freeLook360: string;
  firstPersonShort: string;
  switchCamera: string;
  toggleMic: string;
  toggleSound: string;
  pauseGame: string;

  // Blindfold Anti-Cheat
  antiCheatNightBadge: string;


  // Fun Day Props
  funPropsLabel: string;
  propButtons: Record<PropType, string>;

  youSuffix: string;
  votesUnit: string;
  rolesInPlay: string;
  rolesInPlayNote: string;
  rolesFactionVillage: string;
  rolesFactionWolf: string;
  rolesWolfTotal: string;
  rolesFactionThird: string;
  closeAction: string;

  closeEsc: string;
  backToTitleEsc: string;

  // Drawer Titles & Chat
  drawerChatTitle: string;
  drawerGMTitle: string;
  drawerCardsTitle: string;
  drawerLeaderboardTitle: string;
  drawerHistoryTitle: string;
  drawerRulesTitle: string;
  chatPlaceholder: string;
  sendBtn: string;

  // Pause & Game Over Modals
  pauseTitle: string;
  /** The same sheet in an Online match, which does not pause. */
  settings: string;
  resumeBtn: string;
  backToTitleBtn: string;
  finalResultBadge: string;
  winWerewolves: string;
  winLovers: string;
  winTanner: string;
  winVillagers: string;
  eloNotCounted: string;
  roomOtherTab: string;
  roomUseThisTab: string;
  eloNotCountedSolo: string;
  playAgainBtn: string;

  lobbyOnlineTitle: string;
  lobbyGMTitle: string;
  tabGMOffline: string;
  subTabCreate: string;
  subTabJoin: string;
  yourRoomCodeLabel: string;
  copyCode: string;
  copiedCode: string;
  maxSeatsLabel: (size: number) => string;
  humanCountBadge: (cnt: number) => string;
  botCountBadge: (cnt: number) => string;
  hostRoleLabel: string;
  botRoleLabel: string;
  lbWaitingHostStart: string;
  lbEnterCodeOnline: string;
  lbEnterCodeGM: string;
  lbGMRoomNotFound: (code: string) => string;
  lbGMUnreachable: string;
  lbJoinTimeout: (code: string) => string;
  lbConnecting: string;
  lbGuestReadonly: string;
  lbLeaveRoom: string;
  lbJoinedRoomCode: string;
  lbMaxSeats: string;
  lbSeats: string;
  lbConnectTimeout: string;
  lbRetry: string;
  lbYou: string;
  lbPhaseTimers: string;
  lbTimerFast: string;
  lbTimerStandard: string;
  lbTimerRelaxed: string;
  lbTimerNight: string;
  lbTimerDebate: string;
  lbTimerVote: string;
  lbStarting: string;
  lbSyncingRoom: string;
  lbNoPhysicalDeck: string;
  lbNoPhysicalDeckDesc: string;
  lbHavePhysicalDeck: string;
  lbHavePhysicalDeckDesc: string;
  lbCompanionStep1: (code: string) => string;
  lbCompanionStep2: (code: string) => string;
  lbOpenOnlineRooms: string;
  lbRefresh: string;
  lbNoOpenRooms: string;
  lbInMatch: string;
  lbJoin: string;
  lbOpenGMRooms: string;
  lbNoGMRooms: string;
  lbPhysical: string;
  lbVirtual: string;
  lbJoining: string;
  lbChecking: string;
  startOnlineMatchBtn: (cnt: number, size: number) => string;
  minPlayersWarning: (cnt: number) => string;
  joinGMCardBtn: string;


  randomRoleShort: string;
  phaseTimers: string;
  presetFast: string;
  presetStandard: string;
  presetRelaxed: string;
  nightLabel: string;
  debateLabel: string;
  voteLabel: string;
  gmAssistant: string;
  saveEloHint: string;
  signIn: string;

  mayorTooltip: string;
  briefing: string;
  notebookBtn: string;
  emotesAndProps: string;
  emotes3dLabel: string;
  survivors: string;
  replayVoice: string;
  privateGmNotice: string;
  behindCamBtn: string;
  behindCamShort: string;
  fpvShort: string;
  freeLookTooltip: string;
  loneWolfTonight: string;
  phaseWaitTimersSec: string;
  guestPlayerPrefix: string;
  campfireAbstain: string;
  dayDiscussHint: string;
  timeUpConfirmCue: string;
  packmatesPicked: string;
  bittenPrefix: string;
  homeBtn: string;
  switchToNightRole: string;
  sitBackBtn: string;
  winDraw: string;
  roleRevealRosterTitle: string;
  aliveSuffix: string;
  decreasePlayersAria: string;
  increasePlayersAria: string;
  winReasonVillagers: string;
  winReasonWerewolves: string;
  winReasonLovers: string;
  winReasonTanner: string;
  winReasonDraw: string;
  waitingHostRematch: string;
  storylineLabel: string;
  skipCutsceneBtn: string;
  ghostActorAllDead: string;
  ghostActorPowerSpent: string;
  voiceHttpUnavailable: string;
}

export const UI_TEXT: Record<Language, UITranslationSchema> = {
  vi: {
    changeProfile: 'Hồ Sơ',
    bottomControlHint:
      'Xoay 360° · WASD / D-Pad Đi Bộ Đêm & Bay Hồn Ma · Click Ném Đạo Cụ 3D',
    nightPhaseTitle: (r) => `ĐÊM THỨ ${r}`,
    dayDiscussTitle: (r) => `Ngày ${r}`,
    dayVoteTitle: (r) => `Bỏ phiếu · Ngày ${r}`,
    freeLook360: '360°',
    firstPersonShort: 'Góc Nhìn 1 [V]',
    switchCamera: 'Đổi góc máy 3D',
    toggleMic: 'Bật/Tắt Mic',
    toggleSound: 'Bật/Tắt Âm Thanh [M]',
    pauseGame: 'Tạm Dừng & Menu [P]',
    antiCheatNightBadge: 'CHẾ ĐỘ CHỐNG GIAN LẬN BAN ĐÊM',
    funPropsLabel: 'Đạo Cụ 3D:',
    propButtons: {
      tomato: '🍅 Cà Chua',
      egg: '🥚 Trứng Thối',
      rose: '💐 Tặng Hoa',
      water: '🪣 Tạt Nước',
    },
    youSuffix: '(Bạn)',
    votesUnit: 'PHIẾU',
    rolesInPlay: 'Các vai trong ván',
    rolesInPlayNote: 'Bộ vai chủ phòng đã bật. Không cho biết ai giữ vai nào.',
    rolesFactionVillage: 'Phe Dân',
    rolesFactionWolf: 'Phe Sói',
    rolesWolfTotal: 'Tổng Sói',
    rolesFactionThird: 'Phe thứ 3',
    closeAction: 'Đóng',
    closeEsc: 'Đóng',
    backToTitleEsc: 'Về Sảnh Chính [Esc]',
    drawerChatTitle: 'Chat Làng & Khu Vực Ma',
    drawerGMTitle: 'Trợ Lý Quản Trò Bàn Chơi Thực Tế',
    drawerCardsTitle: 'Phát Thẻ Bài Bí Mật Qua Điện Thoại',
    drawerLeaderboardTitle: 'Bảng Xếp Hạng Cao Thủ Ma Sói',
    drawerHistoryTitle: 'Lịch Sử Các Trận Đấu',
    drawerRulesTitle: 'Cẩm Nang 13 Vai Trò Ma Sói',
    chatPlaceholder: 'Nhập tin nhắn suy luận...',
    sendBtn: 'Gửi',
    pauseTitle: 'Tạm Dừng',
    settings: 'Cài đặt',
    resumeBtn: 'Tiếp tục',
    backToTitleBtn: 'Trang chủ',
    finalResultBadge: 'KẾT QUẢ CHUNG CUỘC',
    winWerewolves: 'PHE MA SÓI CHIẾN THẮNG!',
    winLovers: 'CẶP ĐÔI TÌNH NHÂN CHIẾN THẮNG!',
    winTanner: 'KẺ CHÁN ĐỜI THẮNG ĐỘC LẬP!',
    winVillagers: 'PHE DÂN LÀNG CHIẾN THẮNG!',
    eloNotCounted: 'Cần ≥4 người thật để tính ELO',
    roomOtherTab: 'Phòng đang mở ở tab khác',
    roomUseThisTab: 'Dùng tab này',
    eloNotCountedSolo: 'Solo không tính ELO khi đã đăng nhập',
    playAgainBtn: 'Chơi lại',
    lobbyOnlineTitle: 'Phòng Online',
    lobbyGMTitle: 'Quản Trò',
    tabGMOffline: 'Quản Trò',
    subTabCreate: 'Tạo phòng',
    subTabJoin: 'Vào mã',
    yourRoomCodeLabel: 'Mã phòng',
    copyCode: 'Chép',
    copiedCode: 'Đã chép',
    maxSeatsLabel: (s) => `Số ghế (${s})`,
    humanCountBadge: (c) => `${c} người`,
    botCountBadge: (c) => `${c} bot`,
    hostRoleLabel: '👑 Chủ phòng',
    botRoleLabel: '🤖 Bot AI',
    lbWaitingHostStart: 'Chờ chủ phòng...',
    lbEnterCodeOnline: 'Nhập mã phòng hợp lệ (VD: ONL-4821)',
    lbEnterCodeGM: 'Nhập mã phòng Quản Trò hợp lệ (VD: GM-4821)',
    lbGMRoomNotFound: (c) => `Không tìm thấy phòng Quản Trò "${c}". Hãy kiểm tra lại mã phòng từ Quản Trò.`,
    lbGMUnreachable: 'Không thể kiểm tra phòng Quản Trò. Vui lòng thử lại.',
    lbJoinTimeout: (c) => `Quá thời gian kết nối máy chủ phòng "${c}" (10s). Kiểm tra mạng hoặc bấm Thử lại.`,
    lbConnecting: 'Kết nối...',
    lbGuestReadonly: 'Khách mời · Chỉ Chủ phòng được tùy chỉnh thông tin phòng',
    lbLeaveRoom: 'Rời phòng',
    lbJoinedRoomCode: 'Mã phòng',
    lbMaxSeats: 'Số ghế tối đa',
    lbSeats: 'ghế',
    lbConnectTimeout: 'Không thể kết nối máy chủ phòng trực tuyến sau 10 giây. Vui lòng thử lại.',
    lbRetry: 'Thử lại',
    lbYou: 'Bạn',
    lbPhaseTimers: 'Thời gian pha',
    lbTimerFast: 'Nhanh',
    lbTimerStandard: 'Chuẩn',
    lbTimerRelaxed: 'Thư thả',
    lbTimerNight: 'Đêm',
    lbTimerDebate: 'Ngày',
    lbTimerVote: 'Phiếu',
    lbStarting: 'Đang bắt đầu...',
    lbSyncingRoom: 'Đang đồng bộ...',
    lbNoPhysicalDeck: 'Chia bài trên máy',
    lbNoPhysicalDeckDesc: 'App tự chia vai riêng từng người.',
    lbHavePhysicalDeck: 'Dùng bài giấy',
    lbHavePhysicalDeckDesc: 'Người chơi hoặc Quản trò tự nhập bài.',
    lbCompanionStep1: (c) => `1. Quản Trò mở bảng ${c} để gọi đêm.`,
    lbCompanionStep2: (c) => `2. Người chơi nhập mã ${c} để xem vai của mình.`,
    lbOpenOnlineRooms: 'Phòng Online đang mở trên máy chủ:',
    lbRefresh: 'Làm mới',
    lbNoOpenRooms: 'Chưa có phòng nào đang mở. Hãy tạo phòng mới hoặc nhập mã từ bạn bè!',
    lbInMatch: 'Đang chơi',
    lbJoin: 'Vào ngay',
    lbOpenGMRooms: 'Phòng Quản Trò đang mở:',
    lbNoGMRooms: 'Chưa có phòng Quản Trò nào đang mở. Hãy tạo phòng hoặc nhập mã từ Quản Trò!',
    lbPhysical: '🎴 Bài giấy',
    lbVirtual: '🃏 Chia bài ảo',
    lbJoining: 'Đang vào phòng...',
    lbChecking: 'Đang kiểm tra mã phòng...',
    startOnlineMatchBtn: (c, size) => `Bắt Đầu (${c}/${size})`,
    minPlayersWarning: (c) =>
      `⚠️ Cần tối thiểu 4 người trong phòng để bắt đầu (hiện có ${c} người). Hãy thêm bạn bè hoặc bấm "+1 Bot AI"!`,
    joinGMCardBtn: 'NHẬN THẺ BÀI TỪ PHÒNG QUẢN TRÒ',
    randomRoleShort: 'Vai ngẫu nhiên',
    phaseTimers: 'Thời lượng',
    presetFast: 'Nhanh',
    presetStandard: 'Chuẩn',
    presetRelaxed: 'Thư thả',
    nightLabel: 'Đêm',
    debateLabel: 'Ngày',
    voteLabel: 'Bỏ phiếu',
    gmAssistant: 'Quản Trò',
    saveEloHint: 'Lưu ELO & lịch sử đấu:',
    signIn: 'Đăng nhập',
    mayorTooltip: 'Thị Trưởng có phiếu bầu x2 để phá thế hòa',
    briefing: 'Tin sáng',
    notebookBtn: 'Sổ Tay',
    emotesAndProps: 'Biểu cảm & Đạo cụ',
    emotes3dLabel: 'Biểu cảm 3D:',
    survivors: 'Người sống sót',
    replayVoice: 'Đọc lại',
    privateGmNotice: 'Thông báo mật dành riêng cho bạn',
    behindCamBtn: 'Sau lưng [B]',
    behindCamShort: 'Sau lưng',
    fpvShort: 'Góc 1',
    freeLookTooltip: 'Khóa chuột xoay 360° không giới hạn (bấm Esc để mở khóa chuột)',
    loneWolfTonight: 'Bạn là Sói duy nhất đêm nay — hãy tự chọn mục tiêu.',
    phaseWaitTimersSec: 'Thời gian pha (s)',
    guestPlayerPrefix: 'Khách',
    campfireAbstain: 'Lửa Trại (Phiếu Trắng)',
    dayDiscussHint: 'Chia sẻ manh mối quanh lửa trại trước khi bỏ phiếu',
    timeUpConfirmCue: '⏳ Hết giờ — Xác nhận',
    packmatesPicked: 'Đồng đội Sói chọn:',
    bittenPrefix: 'Bị Sói cắn:',
    homeBtn: 'Trang Chủ',
    switchToNightRole: 'Đổi vai',
    sitBackBtn: 'Ngồi lại vào ghế của bạn [X]',
    winDraw: 'HÒA — KHÔNG CÒN AI SỐNG SÓT!',
    roleRevealRosterTitle: 'Vai trò',
    aliveSuffix: 'sống sót',
    decreasePlayersAria: 'Decrease player count',
    increasePlayersAria: 'Increase player count',
    winReasonVillagers: 'Toàn bộ Ma Sói đã bị tiêu diệt! Bình minh thực sự đã trở lại với Phe Dân Làng!',
    winReasonWerewolves: 'Bầy Ma Sói đã làm chủ hoàn toàn ngôi làng. Phe Ma Sói thắng!',
    winReasonLovers: 'Cặp đôi Tình Nhân khác phe đã vượt qua định kiến và chiến thắng!',
    winReasonTanner: 'Kẻ Chán Đời đã lừa cả làng treo cổ mình thành công và giành chiến thắng tuyệt đối!',
    winReasonDraw: 'Không còn ai sống sót trong ngôi làng. Trận đấu khép lại với kết quả Hòa!',
    waitingHostRematch: '⏳ Đang chờ Chủ phòng bắt đầu ván mới...',
    storylineLabel: 'Kịch bản AI',
    skipCutsceneBtn: 'Bỏ qua ⏭',
    ghostActorAllDead: '💀 Người giữ vai này đã tử trận',
    voiceHttpUnavailable: 'Voice chưa hỗ trợ trên máy chủ hiện tại (chế độ HTTP)',
    ghostActorPowerSpent: '💤 Vai này còn sống nhưng đã hết quyền năng hoặc đang bị phong ấn đêm nay',
  },
  en: {
    changeProfile: 'Profile',
    bottomControlHint:
      'Drag 360° Orbit · WASD / D-Pad Night Walk & Ghost Flight · Tap to Throw 3D Props',
    nightPhaseTitle: (r) => `NIGHT ${r}`,
    dayDiscussTitle: (r) => `Day ${r}`,
    dayVoteTitle: (r) => `Vote · Day ${r}`,
    freeLook360: '360°',
    firstPersonShort: '1st Person [V]',
    switchCamera: 'Switch 3D Camera',
    toggleMic: 'Toggle Mic',
    toggleSound: 'Toggle Sound [M]',
    pauseGame: 'Pause & Menu [P]',
    antiCheatNightBadge: 'NIGHT ANTI-CHEAT BLINDFOLD',
    funPropsLabel: '3D Props:',
    propButtons: {
      tomato: '🍅 Tomato',
      egg: '🥚 Rotten Egg',
      rose: '💐 Rose',
      water: '🪣 Water',
    },
    youSuffix: '(You)',
    votesUnit: 'VOTE(S)',
    rolesInPlay: 'Roles in this game',
    rolesInPlayNote: 'Roles enabled for this match. Never shows who holds which role.',
    rolesFactionVillage: 'Village',
    rolesFactionWolf: 'Wolves',
    rolesWolfTotal: 'Total wolves',
    rolesFactionThird: 'Third party',
    closeAction: 'Close',
    closeEsc: 'Close',
    backToTitleEsc: 'Main Menu [Esc]',
    drawerChatTitle: 'Village & Ghost Chat',
    drawerGMTitle: 'Tabletop Game Master Assistant',
    drawerCardsTitle: 'Mobile Secret Role Card Distributor',
    drawerLeaderboardTitle: 'Werewolf Grandmaster Leaderboard',
    drawerHistoryTitle: 'Match History Archive',
    drawerRulesTitle: 'Encyclopedia of All 13 Roles',
    chatPlaceholder: 'Type your deduction...',
    sendBtn: 'Send',
    pauseTitle: 'Paused',
    settings: 'Settings',
    resumeBtn: 'Resume',
    backToTitleBtn: 'Home',
    finalResultBadge: 'FINAL OUTCOME',
    winWerewolves: 'WEREWOLVES VICTORY!',
    winLovers: 'STAR-CROSSED LOVERS WIN!',
    winTanner: 'SOLO TANNER VICTORY!',
    winVillagers: 'VILLAGERS VICTORY!',
    eloNotCounted: 'ELO needs ≥4 real players',
    roomOtherTab: 'Room is open in another tab',
    roomUseThisTab: 'Use this tab',
    eloNotCountedSolo: 'Solo gives no ELO when signed in',
    playAgainBtn: 'Play again',
    lobbyOnlineTitle: 'Online room',
    lobbyGMTitle: 'Game Master',
    tabGMOffline: 'GM',
    subTabCreate: 'Create',
    subTabJoin: 'Join code',
    yourRoomCodeLabel: 'Room code',
    copyCode: 'Copy',
    copiedCode: 'Copied',
    maxSeatsLabel: (s) => `Seats (${s})`,
    humanCountBadge: (c) => `${c} ${c === 1 ? 'human' : 'humans'}`,
    botCountBadge: (c) => `${c} ${c === 1 ? 'bot' : 'bots'}`,
    hostRoleLabel: '👑 Host',
    botRoleLabel: '🤖 AI Bot',
    lbWaitingHostStart: 'Waiting for host...',
    lbEnterCodeOnline: 'Enter a valid room code',
    lbEnterCodeGM: 'Enter a valid room code',
    lbGMRoomNotFound: (c) => `GM room "${c}" not found. Check the code with your Game Master.`,
    lbGMUnreachable: 'Could not reach GM server. Please try again.',
    lbJoinTimeout: (c) => `Connection timed out while joining "${c}" (10s). Please retry.`,
    lbConnecting: 'Connecting...',
    lbGuestReadonly: 'Guest · Only the Room Host can modify room settings',
    lbLeaveRoom: 'Leave Room',
    lbJoinedRoomCode: 'Room code',
    lbMaxSeats: 'Maximum seats',
    lbSeats: 'seats',
    lbConnectTimeout: 'Could not reach the live room server after 10s. Please retry.',
    lbRetry: 'Retry',
    lbYou: 'You',
    lbPhaseTimers: 'Timers',
    lbTimerFast: 'Fast',
    lbTimerStandard: 'Standard',
    lbTimerRelaxed: 'Relaxed',
    lbTimerNight: 'Night',
    lbTimerDebate: 'Day',
    lbTimerVote: 'Vote',
    lbStarting: 'Starting...',
    lbSyncingRoom: 'Syncing...',
    lbNoPhysicalDeck: 'Deal on device',
    lbNoPhysicalDeckDesc: 'App deals each player a private role.',
    lbHavePhysicalDeck: 'Paper cards',
    lbHavePhysicalDeckDesc: 'Players or GM enter the cards.',
    lbCompanionStep1: (c) => `1. GM opens ${c} to run the nights.`,
    lbCompanionStep2: (c) => `2. Players enter ${c} to see their own role.`,
    lbOpenOnlineRooms: 'Open Online rooms on server:',
    lbRefresh: 'Refresh',
    lbNoOpenRooms: 'No open rooms yet. Create one or enter a friend’s room code!',
    lbInMatch: 'In match',
    lbJoin: 'Join',
    lbOpenGMRooms: 'Active GM rooms on server:',
    lbNoGMRooms: 'No active GM rooms yet. Create one or enter your Game Master’s code!',
    lbPhysical: '🎴 Physical',
    lbVirtual: '🃏 Virtual',
    lbJoining: 'Joining room...',
    lbChecking: 'Checking room...',
    startOnlineMatchBtn: (c, size) => `Start (${c}/${size})`,
    minPlayersWarning: (c) =>
      `⚠️ Need at least 4 players in the room to start (currently ${c}). Invite friends or tap "+1 AI Bot"!`,
    joinGMCardBtn: 'RECEIVE SECRET CARD FROM GM',
    randomRoleShort: 'Random role',
    phaseTimers: 'Timers',
    presetFast: 'Fast',
    presetStandard: 'Standard',
    presetRelaxed: 'Relaxed',
    nightLabel: 'Night',
    debateLabel: 'Day',
    voteLabel: 'Vote',
    gmAssistant: 'GM',
    saveEloHint: 'Save ELO & match history:',
    signIn: 'Sign In',
    mayorTooltip: 'Village Mayor has a 2x tie-breaking vote',
    briefing: 'Briefing',
    notebookBtn: 'Notebook',
    emotesAndProps: 'Emotes & Props',
    emotes3dLabel: '3D Emotes:',
    survivors: 'Survivors',
    replayVoice: 'Replay',
    privateGmNotice: 'Private GM Notice (Only You Can See)',
    behindCamBtn: 'Behind [B]',
    behindCamShort: '3rd',
    fpvShort: 'FPV',
    freeLookTooltip: 'Lock cursor for unlimited 360° look (press Esc to unlock)',
    loneWolfTonight: 'You are the lone Wolf tonight — choose your target.',
    phaseWaitTimersSec: 'Phase time (s)',
    guestPlayerPrefix: 'Guest',
    campfireAbstain: 'Campfire (Abstain)',
    dayDiscussHint: 'Share campfire clues before voting',
    timeUpConfirmCue: '⏳ Time up — Confirm',
    packmatesPicked: 'Packmates picked:',
    bittenPrefix: 'Bitten:',
    homeBtn: 'Home',
    switchToNightRole: 'Swap role',
    sitBackBtn: 'Sit Back on Your Stool [X]',
    winDraw: 'DRAW — NO SURVIVORS!',
    roleRevealRosterTitle: 'Roles',
    aliveSuffix: 'alive',
    decreasePlayersAria: 'Decrease player count',
    increasePlayersAria: 'Increase player count',
    winReasonVillagers: 'Every werewolf has been eliminated! Dawn has truly returned to the Villagers!',
    winReasonWerewolves: 'The Werewolf pack has taken over the village completely. Werewolves win!',
    winReasonLovers: 'The Lovers from opposing sides overcame their differences and won!',
    winReasonTanner: 'The Tanner tricked the whole village into lynching them and wins outright!',
    winReasonDraw: 'No one is left alive in the village. The game ends in a Draw!',
    waitingHostRematch: '⏳ Waiting for Room Host to start a new match...',
    storylineLabel: 'AI Storyline',
    skipCutsceneBtn: 'Skip ⏭',
    ghostActorAllDead: '💀 All holders of this role have fallen',
    ghostActorPowerSpent: '💤 Alive, but power is already spent or sealed tonight',
    voiceHttpUnavailable: "Voice isn't available on this server (HTTP mode)",
  },
};

export interface TranslationSchema {
  gmConfirmLynchBtn: string;
  gmResolveNight: string;
  gmNextStep: string;
  gmAssistant: string;
  leaderboard: string;
  roomId: string;
  alive: string;
  dead: string;
  castVote: string;
  language: string;
  gmCopyCode: string;
  gmZoomQr: string;
  gmAddBtn: string;
  gmSkipLynchBtn: string;
}

export const TRANSLATIONS: Record<Language, TranslationSchema> = {
  vi: {
    gmConfirmLynchBtn: 'Xác Nhận Treo Cổ',
    gmResolveNight: 'Kết Thúc Đêm & Tính Toán',
    gmNextStep: 'Bước Tiếp Theo',
    gmAssistant: 'Trợ Lý Quản Trò',
    leaderboard: 'Bảng Xếp Hạng',
    roomId: 'Mã Phòng',
    alive: 'Còn sống',
    dead: 'Đã chết',
    castVote: 'Bỏ Phiếu',
    language: 'Ngôn ngữ',
    gmCopyCode: 'Chép mã',
    gmZoomQr: '🔍 Phóng to QR',
    gmAddBtn: 'Thêm',
    gmSkipLynchBtn: 'Không treo cổ ai',
  },
  en: {
    gmConfirmLynchBtn: 'Confirm Execution',
    gmResolveNight: 'Resolve Night & Calculate',
    gmNextStep: 'Next Night Step',
    gmAssistant: 'Game Master Assistant',
    leaderboard: 'Leaderboard',
    roomId: 'Room Code',
    alive: 'Alive',
    dead: 'Eliminated',
    castVote: 'Cast Vote',
    language: 'Language',
    gmCopyCode: 'Copy code',
    gmZoomQr: '🔍 Zoom QR',
    gmAddBtn: 'Add',
    gmSkipLynchBtn: 'No execution',
  },
};
