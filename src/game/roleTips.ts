// What a seat is told about playing: the facts of the rules it cannot do without, and a few pieces of other players'
// experience drawn for this bot in this match, so that two seats with the same role do not think alike. Every tip
// stands on its own and tells what is won and lost; none is an order or a line to say. Sources: the task's nguon.md.
// Written to this game's rules (roles.ts, rules.ts).
import type { RoleId } from '../types/game.ts';

export interface Tip {
  vi: string;
  en: string;
}
const t = (vi: string, en: string): Tip => ({ vi, en });

/** Facts every seat needs. The brain's own prompt already carries the vote and win rules. */
export const COMMON_RULES: Tip[] = [
  t('Chết hay bị treo đều không lật vai; tới hết ván mới biết ai là gì.', 'No card is turned over when somebody dies or hangs; roles are known only when the game ends.'),
  t('Đêm không ai chết có thể do người bị cắn được che, được cứu, là Già Làng chịu đòn đầu, hoặc là Bán Sói vừa hóa Sói.', 'A night without a death can mean the bitten one was shielded, healed, was the Elder taking a first bite, or was the Cursed turning Wolf.'),
];

const SEER_SEES = t('Tiên Tri chỉ thấy Sói và Sói Con là Sói; mọi vai khác, kể cả Kẻ Phản Bội và Bán Sói chưa bị cắn, đều hiện không phải Sói.', 'The Seer reads only Werewolves and the Wolf Pup as Wolf; every other role, the Traitor and an unbitten Cursed included, reads as not a Wolf.');

/** The rules of each role: never drawn, always all of them. */
export const ROLE_RULES: Record<RoleId, Tip[]> = {
  villager: [t('Dân Làng không có năng lực ban đêm.', 'A Villager has no night power.')],
  werewolf: [
    t('Đêm cả bầy Sói cùng chọn người để cắn; Sói biết mặt nhau.', 'At night the pack chooses whom to bite together, and Wolves know one another.'),
    t('Sói Con chết thì đêm kế tiếp bầy được cắn hai người.', 'When the Wolf Pup dies, the pack bites two the next night.'),
    SEER_SEES,
  ],
  seer: [t('Mỗi đêm soi một người, biết người đó là Sói hay không, không biết vai.', 'Each night you check one player and learn Wolf or not, never the role.'), SEER_SEES],
  bodyguard: [
    t('Mỗi đêm che một người, kể cả chính mình, khỏi vết cắn; không che một người hai đêm liền.', 'Each night you shield one player, yourself allowed, from the bite; never the same player two nights running.'),
    t('Khiên không chặn thuốc độc và đạn Thợ Săn.', 'The shield stops neither poison nor the Hunter’s bullet.'),
  ],
  witch: [
    t('Có một bình cứu và một bình độc, mỗi bình dùng một lần; độc xuyên khiên. Bàn nhỏ thì đêm đầu chưa dùng được độc.', 'You hold one healing potion and one poison, each used once; poison passes the shield. At a small table there is no poison the first night.'),
    t('Bạn chỉ được xem người sắp chết vì vết cắn: ai được che, Già Làng chịu đòn đầu và Bán Sói bị cắn đều không hiện ra.', 'You are shown only who is about to die of the bite: a shielded player, the Elder’s first bite and a bitten Cursed do not appear.'),
  ],
  hunter: [
    t('Mỗi đêm được ghim một người hoặc không ghim ai. Súng chỉ nổ khi bạn chết ban đêm: bị cắn, trúng độc, hay chết theo tình nhân; bị làng treo thì không nổ.', 'Each night you mark one player or nobody. The gun fires only if you die at night: bitten, poisoned or following a lover; not if the village hangs you.'),
    t('Đạn xuyên cả khiên và thuốc cứu.', 'The shot passes both the shield and the healing potion.'),
  ],
  cupid: [t('Đêm đầu ghép hai người thành đôi, có thể gồm chính mình; một người chết thì người kia chết theo. Đôi khác phe thắng riêng khi chỉ còn hai người họ.', 'On the first night you pair two players, yourself allowed; when one dies the other follows. A mixed pair wins on its own when only they are left.')],
  wolf_pup: [
    t('Bạn là Sói: đêm cắn cùng bầy, Tiên Tri soi ra Sói.', 'You are a Wolf: you bite with the pack, and the Seer reads you as Wolf.'),
    t('Bạn chết, kể cả bị treo, thì đêm kế tiếp bầy được cắn hai người.', 'When you die, hanging included, the pack bites two the next night.'),
  ],
  tanner: [t('Bạn thắng một mình, và chỉ khi bị làng bỏ phiếu treo; chết cách khác là không thắng.', 'You win alone, and only when the village votes to hang you; dying any other way does not win.')],
  elder: [
    t('Bạn chịu được vết cắn đầu của Sói; thuốc độc và đạn vẫn giết.', 'You survive the first Wolf bite; poison and the bullet still kill.'),
    t('Làng treo Già Làng thì mọi vai của phe Dân mất năng lực.', 'If the village hangs the Elder, every village role loses its power.'),
  ],
  doppelganger: [t('Đêm đầu chọn một người làm mẫu; người đó chết thì bạn nhận vai và phe của họ.', 'On the first night you pick a model; when that player dies you take their role and side.')],
  cursed: [
    t('Bạn là Dân cho tới khi bị Sói cắn mà không được che: khi đó không chết mà hóa Sói, theo bầy.', 'You are a Villager until the Wolves bite you with no shield on you: then you do not die but turn Wolf and join the pack.'),
    SEER_SEES,
  ],
  traitor: [t('Bạn thuộc phe Sói nhưng không biết ai là Sói và không thức cùng bầy. Tiên Tri soi ra không phải Sói, và bạn không được đếm vào quân số Sói.', 'You are on the Wolves’ side but do not know who they are and do not wake with them. The Seer reads you as not a Wolf, and you are not counted among the Wolves.')],
};

export const TABLE_TIPS: Tip[] = [
  t('Nhớ bộ bài lúc đầu và đếm người còn sống thì biết ván còn dài hay ngắn; còn dài thì chờ thêm được, mà mỗi đêm chờ lại mất người.', 'The opening deck and the number still alive say how long the game can run; a long one leaves room to wait, and every night of waiting costs somebody.'),
  t('Lời dễ bịa, còn phiếu thì ai cũng thấy: ai vào trước, ai đứng ngoài, ai đổi giữa chừng. Đọc phiếu chắc hơn nghe, nhưng Sói cũng biết mà bỏ phiếu cho đẹp.', 'Words are easy to make up while ballots are seen by all: who came first, who stayed out, who switched. They tell more than talk, though Wolves know it and vote to look good.'),
  t('Phiếu dồn rất nhanh về một người có thể vì làng thấy đúng, cũng có thể vì ai đó đang dắt. Đứng ngoài thì khỏi mắc bẫy mà mất tiếng nói trong lần treo đó.', 'A wagon that grows fast may be the village seeing right, or somebody leading it. Staying off avoids the trap and gives up your say in that hanging.'),
  t('Hai lời kể đá nhau thì ít nhất một bên dối hoặc nhớ lầm. Xem ai nói lúc nào và được lợi gì; người nói trơn tru hơn chưa chắc là người thật.', 'When two accounts clash, at least one side lies or misremembers. Look at when each spoke and what they gain; the smoother teller need not be the true one.'),
  t('Người chết đêm qua từng cản đường ai đó là một manh mối, mà cũng là chỗ Sói hay mượn để đổ tội cho người khác.', 'Whose way last night’s dead stood in is a lead, and also what Wolves borrow to frame somebody else.'),
  t('Chuyện mấy ngày trước đáng xem lại: ai đổi giọng, ai bỗng thôi nhắc tới một người. Nhiều người đổi ý vì nghe ra điều mới, nên đổi ý chưa phải là dối.', 'Earlier days repay a second look: who changed tone, who suddenly stopped mentioning someone. Many change their minds on hearing something new, so a change is no proof of lying.'),
  t('Người ít nói hay run dễ thành đích vì nghi họ chẳng tốn gì. Có người vốn vậy, có người đang giấu, nên so với cách chính họ chơi từ đầu ván.', 'The quiet or nervous are easy targets because doubting them costs nothing. Some are just like that and some are hiding, so compare them with how they played earlier.'),
  t('Bỏ trắng thì không ai chết oan hôm đó, vai có năng lực thêm một đêm làm việc và làng thêm chuyện để so; đổi lại Sói cũng thêm một lần cắn.', 'A blank vote hangs nobody by mistake that day, gives the powers another night and the village more to compare; the Wolves also get another bite.'),
  t('Nói nhiều thì dẫn được làng mà dễ bị Sói để mắt; nói ít thì yên thân mà ý mình chẳng tới được ai.', 'Talking much can lead the village and draws the Wolves’ eye; talking little keeps you safe and your view reaches nobody.'),
  t('Có một người mình tin được thì hai cái đầu tính tốt hơn một, nhưng tin lầm thì bị dắt mà không hay.', 'Somebody you can trust makes two heads instead of one; trusting wrongly means being led without noticing.'),
];

export const ROLE_TIPS: Record<RoleId, Tip[]> = {
  villager: [
    t('Không có gì phải giấu nên được nói thẳng điều mình nghĩ, kể cả khi chưa chắc; đổi lại nói sai thì người ta nhớ.', 'With nothing to hide you may say what you think even unsure; people remember when you were wrong.'),
    t('Giữ trong đầu ai từng bênh ai, ai lảng lúc nào, tới khi một lời khai bị bác thì đem ra so. Nói hết sớm quá thì Sói biết mà tránh.', 'Keeping track of who defended whom and who slipped away pays off when a claim falls. Laying it all out early lets the Wolves steer clear.'),
    t('Xưng Dân thường sớm giúp Sói khoanh được chỗ có năng lực; để mập mờ thì Sói phải đoán, mà làng cũng khó tin mình hơn.', 'Calling yourself plain early helps the Wolves narrow down the powers; staying vague makes them guess and makes the village trust you less.'),
    t('Có Dân ra vẻ biết nhiều để Sói để ý mình thay cho vai quan trọng. Được thì giữ được người có năng lực, hỏng thì làng rối và mình mất tin.', 'Some Villagers act as if they know a lot so the Wolves look at them instead of a key role. It may save that player, or muddle the village and cost your credit.'),
    t('Đi theo người mình tin thì phiếu làng đỡ vỡ vụn, mà người đó là Sói thì mình thành tay giúp.', 'Following somebody you trust keeps the village’s ballots together, and makes you their helper when they turn out to be a Wolf.'),
    t('Nghĩ khác cả làng có khi là người duy nhất thấy đúng, cũng có khi là người bị dồn tiếp theo.', 'Thinking unlike the whole village may make you the only one who sees it, or the next one cornered.'),
  ],
  werewolf: [
    t('Con Sói dễ lọt là con thật sự nghĩ về chuyện đã xảy ra như đang đi tìm Sói; nhiệt tình quá thì phải nhớ kỹ mình đã nói gì.', 'The Wolf that slips through thinks about what happened as if hunting Wolves; too much zeal means much to keep straight.'),
    t('Cắn người suy luận giỏi làm làng yếu đi, mà cái chết đó dễ chỉ ngược về ai từng cãi với họ.', 'Biting a sharp player weakens the village, and that death can point back at whoever argued with them.'),
    t('Để sống người đang bị làng nghi thì làng còn chỗ treo nhầm; cắn họ là phí, trừ khi muốn làng mất hướng.', 'Leaving a suspected player alive gives the village somebody wrong to hang; biting them wastes that, unless you want the village to lose its bearings.'),
    t('Bênh đồng bọn giữ được quân mà dễ lộ là đi đôi; hết cứu thì bỏ phiếu treo nó cho đỡ bị gắn, bầy bớt một con và làng không được xem vai.', 'Defending a packmate keeps numbers and ties you together; voting out a lost one loosens the tie, costs a fang, and no card shows you were right.'),
    t('Nhận vai giả có thể được làng nghe, đổi lại đêm nào cũng phải kể khớp và người cầm vai thật có thể lên tiếng.', 'A false claim can get the village to follow you, but every night has to add up and the real holder may answer.'),
    t('Bị chắn thì đổi mục tiêu cho chắc ăn, cắn lại đúng người đó thì có khi trúng lúc họ hở.', 'After a blocked bite, moving on is safer, while biting the same player again may catch them uncovered.'),
    t('Phiếu cả bầy đi cùng nhau thì mạnh mà người chịu nhìn phiếu sẽ thấy; tản ra thì kín mà yếu.', 'A pack voting as one is strong and visible to anybody reading ballots; split votes hide you and weigh less.'),
  ],
  seer: [
    t('Soi người được tin thì kết quả dùng được lâu; soi người đang bị dồn thì kịp cứu hoặc kịp chốt.', 'Checking somebody trusted gives a result that lasts; checking somebody cornered can save them or settle it in time.'),
    t('Ra mặt sớm thì làng có người để tin và Bảo Vệ biết che ai, mà Sói cũng biết cắn ai hoặc cử con khác nhận giả.', 'Coming out early gives the village somebody to trust and the Bodyguard somebody to guard, and tells the Wolves whom to bite or to rival.'),
    t('Giấu lâu thì gom được nhiều kết quả, nhưng chết là mang theo hết.', 'Waiting gathers more results, which all die with you.'),
    t('Không xưng vai vẫn lái được phiếu bằng ý kiến của mình, song đổi thái độ với một người chỉ sau một đêm là dấu Sói hay đọc.', 'Without claiming you can still steer ballots by opinion, though a change of heart about someone after one night is what Wolves read.'),
    t('Khoan kể một người đã soi sạch thì người đó đỡ bị cắn và mình còn thứ để đưa ra sau; chết trước thì làng mất luôn kết quả ấy.', 'Not yet naming a cleared player spares them a bite and leaves you something for later; die first and the village loses that result.'),
    t('Gặp người nhận giả, cãi tay đôi dễ thành hai người như nhau; để các đêm sau kiểm thì chắc hơn, mà làng có thể treo nhầm trước đó.', 'Quarrelling with a rival claimant can make the two of you look alike; later nights test better, but the village may hang wrongly before then.'),
  ],
  bodyguard: [
    t('Đoán ý bầy Sói: hôm qua ai làm chúng khó chịu, ai vừa khai vai, ai đang được cả làng nghe. Sói cũng đoán ngược lại mình.', 'Guess the pack: who annoyed them yesterday, who just claimed, who the village listens to. They are guessing you back.'),
    t('Tự che thì giữ được mình; che người khác thì may ra giữ được người đang có thông tin cho làng.', 'Shielding yourself keeps you; shielding another may keep the one who holds information for the village.'),
    t('Đêm nào cũng che người ai cũng đoán ra thì Sói cắn người khác; che lệch đi có thể đỡ đúng, cũng có thể bỏ trống người quan trọng.', 'Guarding the obvious player every night sends the Wolves elsewhere; guarding off it may catch them, or leave the key player bare.'),
    t('Mừng ra mặt hay bênh một người quá chắc sau đêm yên thì Sói đoán được ai là Bảo Vệ.', 'Looking pleased, or vouching too firmly for someone after a quiet night, shows the Wolves who guards.'),
    t('Sau đêm đỡ trúng, người đó đang hở và Sói biết; chúng có thể cắn lại, cũng có thể đoán mình tính tới mà đổi.', 'After a save that player is open and the Wolves know it; they may bite again, or expect you to expect it and move.'),
    t('Lộ mình là Bảo Vệ thì lời mình nặng hơn, đổi lại Sói dễ cắn mình trước rồi mới tới người mình che.', 'Coming out as Bodyguard gives your words weight, and invites the Wolves to take you before the ones you guard.'),
  ],
  witch: [
    t('Cứu sớm giữ được người mà có thể phí vào người ít việc; để dành cho vai quan trọng thì lỡ mình chết là bình bỏ không.', 'An early heal keeps somebody and may be spent on one who matters little; saved for a key role, it is lost if you die first.'),
    t('Độc trúng Sói thì đổi thế trận, trúng Dân thì làng mất hai người một đêm; chờ thêm thì chắc hơn mà có thể không còn kịp.', 'Poison on a Wolf turns the game, on a Villager the village loses two in a night; waiting makes you surer and may make you late.'),
    t('Khó chịu với người hay cãi mình và nghi người đó là hai chuyện; lẫn lộn thì bình độc đi lạc.', 'Being irritated by someone who argues with you is not the same as suspecting them; mix the two up and the poison goes astray.'),
    t('Biết ai bị cắn thì thử được lời người khác kể về đêm đó, mà nói ra là Sói biết mình biết.', 'Knowing who was bitten lets you test what others say about that night, and saying so tells the Wolves what you know.'),
    t('Nói ra mình đã cứu ai thì người đó dễ tin mình, mà Sói cũng biết Phù Thủy là ai.', 'Saying whom you saved earns their trust, and tells the Wolves who the Witch is.'),
    t('Không thấy ai để cứu cũng là một tin: có thể làng vừa thêm một con Sói, cũng có thể chỉ là khiên đỡ đúng.', 'Being shown nobody is news too: the village may just have gained a Wolf, or the shield may simply have held.'),
  ],
  hunter: [
    t('Ghim người đáng ngờ nhất thì chết cũng kéo theo được, mà trúng Dân là tự hại phe mình; không ghim thì khỏi bắn lầm mà cũng chẳng kéo được ai.', 'Marking your strongest suspect takes someone with you and hurts your side on a Villager; marking nobody avoids that and takes no one.'),
    t('Người vừa cãi với mình chưa chắc là Sói; ghim theo cơn giận dễ mất phát đạn.', 'Whoever just quarrelled with you need not be a Wolf; a mark set in anger easily wastes the shot.'),
    t('Ai cứ gợi cho mình nghi một người thì đáng để ý, vì Sói hay mượn súng; cũng có Dân nhiệt tình thật.', 'Whoever keeps feeding you a suspect deserves a look, since Wolves like to borrow a gun; some Villagers are simply keen.'),
    t('Khai mình là Thợ Săn thì Sói ngại cắn, đổi lại chúng dễ xoay sang xúi làng treo.', 'Claiming Hunter makes the Wolves wary of biting, and they may turn to having you hanged.'),
    t('Giấu vai thì Sói cắn có thể vướng súng, mà lúc bị dồn làng cũng không biết mình đáng giữ.', 'Hidden, you may catch a biting Wolf with the gun, and when cornered the village does not know you are worth keeping.'),
    t('Phiếu và lời khai mới mỗi ngày đáng để ghim lại; giữ mãi một mục tiêu thì chắc tay mà dễ bỏ lỡ điều vừa lộ ra.', 'Each day’s ballots and claims are reason to set the mark again; holding one target is steady and may miss what just came out.'),
  ],
  cupid: [
    t('Ghép chính mình thì có một đồng minh chắc chắn, mà chung luôn một mạng.', 'Pairing yourself buys a sure ally and one shared life.'),
    t('Ghép người giỏi với người ít nói thì người giỏi có lý do giữ người kia, mà mất một là mất hai.', 'Pairing a strong player with a quiet one gives the strong one a reason to protect, and one loss takes both.'),
    t('Bênh đôi thì giữ được họ, bênh lộ quá thì Sói hay làng nhìn ra và một đòn ăn hai.', 'Backing the pair keeps them; back them too plainly and one bite or one vote takes both.'),
    t('Đôi lệch phe sẽ đi ngược lợi ích của mình; xem họ né nghi nhau thì đoán được, mà nói ra là mất cả hai.', 'A mixed pair works against your interest; how they avoid doubting each other gives it away, and exposing it costs both.'),
    t('Giữ kín việc mình biết thì yên thân, mà cũng để phí một manh mối chỉ mình có.', 'Keeping what you know to yourself keeps you safe and wastes a clue only you hold.'),
  ],
  wolf_pup: [
    t('Bị làng treo không hẳn là lỗ vì bầy được cắn đôi; đổi lại mất một lá phiếu ban ngày, mà về cuối lá đó có khi quyết định.', 'Being hanged is no pure loss since the pack bites twice; it costs a daytime ballot, which late in the game may decide it.'),
    t('Hút nghi ngờ về mình cho đồng bọn thoát có thể đáng, nhưng để bị treo dễ quá thì người tinh ý lần sang ai từng đi cùng mình.', 'Drawing suspicion so a packmate escapes can pay, but going too willingly sends sharp players after those who stood with you.'),
    t('Chơi kín để sống lâu thì bầy thêm phiếu, chết đúng lúc thì bầy thêm một nạn nhân.', 'Staying hidden gives the pack another vote; dying at the right moment gives it another victim.'),
  ],
  tanner: [
    t('Trông như một con Sói vụng thì dễ bị dồn; lộ liễu quá thì người có kinh nghiệm nhận ra và để yên.', 'Looking like a clumsy Wolf draws the vote; too obvious and experienced players see it and leave you be.'),
    t('Tự nhận tội thẳng ít ai tin; chống đỡ vừa phải rồi đuối dần thường được việc hơn, mà đuối quá sớm thì lộ ý.', 'A plain confession is seldom believed; a fair fight that slowly fails works better, though failing too soon shows the aim.'),
    t('Kín quá thì chẳng ai buồn dồn phiếu, ồn quá thì Sói cũng để mắt mà cắn mất.', 'Too quiet and nobody bothers voting for you; too loud and the Wolves may bite you first.'),
    t('Khai một vai dễ bị bác có thể kéo làng về phía mình, mà Sói có thể tin thật rồi cắn.', 'A claim that is easy to knock down can turn the village on you, and the Wolves may believe it and bite.'),
    t('Phiếu khó hiểu khiến người ta nhớ tới mình, làm quá thì thành trò đùa và không ai tính nữa.', 'Odd ballots make people remember you; overdo it and you become a joke nobody counts.'),
  ],
  elder: [
    t('Bị dồn thì nói ra vai cho làng lý do để ngừng tay, mà ai cũng mạo nhận được và Sói biết phải làm gì tiếp.', 'Cornered, naming your role gives the village a reason to stop, though anybody can claim it and the Wolves learn what to do next.'),
    t('Giấu kín thì Sói cắn mình là phí một đêm, mà làng lại dễ treo nhầm mình.', 'Hidden, you turn a bite on you into a wasted night, and the village may more easily hang you.'),
    t('Khó chết hơn nên ra mặt dẫn làng bớt rủi, nhưng dẫn hăng quá thì thành đích đầu tiên.', 'Being harder to kill makes leading less risky, but leading too hard makes you the first target.'),
    t('Biết mình vừa đỡ một vết cắn thì hiểu Sói đang nhắm ai, mà nói ra là lộ.', 'Knowing you took a bite shows whom the Wolves went for, and saying so gives you away.'),
  ],
  doppelganger: [
    t('Chưa đổi vai thì chơi như Dân; giữ được lòng tin ở cả hai hướng là vốn cho sau này, mà lưng chừng quá thì chẳng ai tin.', 'Before the change you play as a Villager; credit in both directions is capital for later, and too much fence-sitting earns none.'),
    t('Để ý người mẫu thì đoán được vai mà chuẩn bị, nhìn chằm chằm một người thì người khác cũng để ý mình.', 'Watching your model lets you guess the role and prepare; watching too closely gets you watched.'),
    t('Người mẫu có vẻ giữ năng lực thì họ sống là làng còn thông tin, họ chết thì quyền đó sang mình.', 'When your model seems to hold a power, their life keeps information in the village and their death passes the power to you.'),
    t('Người mẫu có vẻ là Sói thì bênh hay đẩy họ đều để lại dấu mà sau này mình phải sống chung.', 'When your model seems a Wolf, defending or pushing them leaves a trail you may have to live with.'),
    t('Khai chuyện mình đã đổi vai có thể giúp làng, mà khó kiểm nên dễ bị nghi.', 'Telling that your role changed may help the village, and being hard to check it draws doubt.'),
  ],
  cursed: [
    t('Lúc còn là Dân mà hết lòng cho làng thì được tin, và lòng tin đó còn dùng được dù chuyện gì xảy ra sau này.', 'Working hard for the village while you are a Villager earns trust that stays useful whatever happens later.'),
    t('Hóa Sói rồi thì lời đã nói lúc còn là Dân giúp che mình; đổi thái độ đột ngột là chỗ dễ lộ nhất.', 'Once turned, what you said as a Villager helps hide you; a sudden change of manner is what gives you away.'),
    t('Kết quả soi sạch từ trước vẫn che được cho tới khi bị soi lại; ỷ vào nó quá thì lộ khi Tiên Tri quay lại.', 'An old clean check shields you until you are checked again; lean on it too much and the Seer’s return exposes you.'),
    t('Nói ra vai khiến làng phải tính thêm khả năng mình đã đổi phe, mà cũng có khi được tin vì dám nói.', 'Naming your role makes the village weigh that you may have changed sides, and may also earn trust for saying it.'),
    t('Mong được cắn để đổi phe là bỏ mất phe đang đứng; đêm cắn chọn ai không nằm trong tay mình.', 'Hoping for the bite means giving up the side you are on, and whom they bite is not in your hands.'),
  ],
  traitor: [
    t('Không biết ai là Sói thì phải đọc như Dân: ai bị dồn mà được che, ai lái phiếu khỏi ai; đoán sai thì có khi giúp nhầm làng.', 'Not knowing the pack, you read it as a Villager would: who is shielded, who steers votes away; guess wrong and you help the village.'),
    t('Hút phiếu về mình giúp phe vì làng phí một ngày, đổi lại bầy mất một người nói giúp.', 'Drawing ballots onto yourself wastes the village a day, and costs the pack a voice.'),
    t('Làm rối lời khai và dựng nghi ngờ lên người đang dẫn làng có lợi cho phe, làm lộ quá thì làng nhìn ra mình đứng bên nào.', 'Muddling claims and casting doubt on the village’s leader helps your side; overdone, it shows which side that is.'),
    t('Được Tiên Tri soi sạch thì lời mình dễ được nghe, dùng quá tay thì người ta nhớ ra soi không phân biệt được Kẻ Phản Bội.', 'A clean check makes people listen to you; push it too far and they remember a check cannot tell a Traitor.'),
    t('Bênh một người quá lộ có thể chỉ cho làng đúng con Sói.', 'Defending somebody too openly can point the village straight at a Wolf.'),
    t('Đẩy nhầm chỗ có khi trúng Sói mà mình chưa biết, ngồi yên thì chẳng giúp được ai.', 'Pushing in the wrong place may hit a Wolf you do not know, and sitting still helps nobody.'),
  ],
};

const ROLE_DRAW = 3;
const TABLE_DRAW = 2;

// FNV-1a with a last mix, so that keys differing in one character do not sort alike
const hash = (s: string): number => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  return (h ^ (h >>> 13)) >>> 0;
};
const draw = (list: Tip[], n: number, seed: string): Tip[] => {
  const picked = new Set(list.map((_, i) => [hash(`${i}/${seed}`), i]).sort((a, b) => a[0] - b[0]).slice(0, n).map(([, i]) => i));
  return list.filter((_, i) => picked.has(i));
};

/**
 * What one seat is told: every rule of its role, and a handful of tips that are its own for the match. `seed` names the
 * match and the bot (`${matchKey}:${botId}`): the same pair always draws the same set. A Wolf Pup also draws from the
 * Werewolf's tips.
 */
export function drawTips(role: RoleId, seed: string, lang: 'vi' | 'en'): { rules: string[]; role: string[]; table: string[] } {
  const own = role === 'wolf_pup' ? [...ROLE_TIPS.wolf_pup, ...ROLE_TIPS.werewolf] : ROLE_TIPS[role];
  const say = (list: Tip[]) => list.map((x) => x[lang]);
  return { rules: say([...ROLE_RULES[role], ...COMMON_RULES]), role: say(draw(own, ROLE_DRAW, `${role}:${seed}`)), table: say(draw(TABLE_TIPS, TABLE_DRAW, seed)) };
}
