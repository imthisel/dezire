import type { ThemeId } from './quoteLibrary'

/*
 * Time → Motivation → Bible: verses to live by, with who said each one, when, and what it means. The words are the Berean
 * Standard Bible's (modern English, in the public domain). Some are part of a longer verse, never changed. Each keeps its id
 * by where it is in the Bible, so its words here can be corrected freely.
 */

export const BIBLE_VERSION = 'Berean Standard Bible'

export type BibleTopic = 'peace' | 'strength' | 'courage' | 'hope' | 'guidance' | 'love' | 'wisdom' | 'work' | 'money' | 'fresh'

/** `theme`: where it belongs among the everyday words, for when everything is mixed. */
export const BIBLE_TOPICS: { id: BibleTopic; label: string; color: string; theme: ThemeId }[] = [
  { id: 'peace', label: 'Worry and peace', color: '#2dd4bf', theme: 'calm' },
  { id: 'strength', label: 'Strength', color: '#fb923c', theme: 'hard' },
  { id: 'courage', label: 'Fear and courage', color: '#fb7185', theme: 'courage' },
  { id: 'hope', label: 'Hope', color: '#818cf8', theme: 'hard' },
  { id: 'guidance', label: 'Guidance', color: '#a78bfa', theme: 'belief' },
  { id: 'love', label: 'Love and people', color: '#f472b6', theme: 'growth' },
  { id: 'wisdom', label: 'Wisdom', color: '#fbbf24', theme: 'growth' },
  { id: 'work', label: 'Work', color: '#38bdf8', theme: 'discipline' },
  { id: 'money', label: 'Money', color: '#34d399', theme: 'growth' },
  { id: 'fresh', label: 'Forgiveness and new starts', color: '#22d3ee', theme: 'start' },
]

/** [what it says, where it is, what it means there, how it was worded before (its id then, so favorites still find it)] */
type Verse = [text: string, ref: string, context: string, was?: string]

export const BIBLE: Record<BibleTopic, Verse[]> = {
  peace: [
    ['Be anxious for nothing, but in everything, by prayer and petition, with thanksgiving, present your requests to God. And the peace of God, which surpasses all understanding, will guard your hearts and your minds in Christ Jesus.', 'Philippians 4:6–7', 'Paul wrote this from prison. Instead of carrying the worry, tell God about it and thank Him, and His peace will stand guard over your mind.'],
    ['Come to Me, all you who are weary and burdened, and I will give you rest.', 'Matthew 11:28–30', 'Jesus is speaking to people worn out by strict religious rules. He offers rest, not one more list of things to do.'],
    ['Peace I leave with you; My peace I give to you. I do not give to you as the world gives. Do not let your hearts be troubled; do not be afraid.', 'John 14:27', 'Said at the Last Supper, hours before His arrest. This peace doesn’t depend on things going well.'],
    ['Cast all your anxiety on Him, because He cares for you.', '1 Peter 5:7', 'Peter wrote to Christians suffering for their faith. You don’t have to carry it alone, because God cares about you personally.'],
    ['Therefore do not worry about tomorrow, for tomorrow will worry about itself. Today has enough trouble of its own.', 'Matthew 6:34', 'From the Sermon on the Mount. Jesus had just pointed to the birds God feeds. Deal with today, and trust God with the rest.'],
    ['Who of you by worrying can add a single hour to his life?', 'Matthew 6:27', 'From the Sermon on the Mount, as a question to people anxious about food and clothes. Worry uses up energy and changes nothing.'],
    ['Be still and know that I am God.', 'Psalm 46:10', 'A song for times of war and disaster. God tells everyone to stop striving and remember who is in control.'],
    ['You will keep in perfect peace the steadfast of mind, because he trusts in You.', 'Isaiah 26:3', 'From a song of trust for a nation under threat. A mind that keeps returning to God stays steady.'],
    ['When anxiety overwhelms me, Your consolation delights my soul.', 'Psalm 94:19', 'The writer is surrounded by injustice and is honest about his anxiety. What calmed him was God’s comfort, not a change in his situation.'],
    ['I will lie down and sleep in peace, for You alone, O LORD, make me dwell in safety.', 'Psalm 4:8', 'David’s evening prayer while people were turning against him. A good verse for nights when your mind won’t rest.'],
  ],
  strength: [
    ['I can do all things through Christ who gives me strength.', 'Philippians 4:13', 'Paul isn’t talking about winning at anything. He had learned to be content whether hungry or full, and Christ gave him the strength for both.', 'I can do all things through Christ which strengtheneth me.'],
    ['But those who wait upon the LORD will renew their strength; they will mount up with wings like eagles; they will run and not grow weary, they will walk and not faint.', 'Isaiah 40:31', 'Written for a tired people far from home who felt God had forgotten them. Waiting on Him renews you, even if all you can do today is walk.', 'They that wait upon the Lord shall renew their strength; they shall mount up with wings as eagles.'],
    ['My grace is sufficient for you, for My power is perfected in weakness.', '2 Corinthians 12:9', 'Paul asked three times for a painful “thorn” to be taken away. This was God’s answer: His strength shows best where yours runs out.'],
    ['God is our refuge and strength, an ever-present help in times of trouble.', 'Psalm 46:1', 'The song describes mountains falling into the sea. Even then, God is close and ready to help.'],
    ['My flesh and my heart may fail, but God is the strength of my heart and my portion forever.', 'Psalm 73:26', 'Asaph nearly gave up, envying people who did wrong and prospered. He ends here: everything else can fail, but God stays.'],
    ['Do not grieve, for the joy of the LORD is your strength.', 'Nehemiah 8:10', 'The people wept when they heard how far they had drifted from God’s law. They were told not to grieve but to celebrate, because God’s joy would hold them up.'],
    ['The LORD is my strength and my shield; my heart trusts in Him, and I am helped.', 'Psalm 28:7', 'David begins this psalm begging to be heard and ends it thanking God. Trust came first, then help, then joy.'],
  ],
  courage: [
    ['Have I not commanded you to be strong and courageous? Do not be afraid; do not be discouraged, for the LORD your God is with you wherever you go.', 'Joshua 1:9', 'Moses had died and Joshua had to lead Israel into an unknown land. The courage asked of him rests on one promise: you won’t go alone.', 'Be strong and of a good courage; be not afraid.'],
    ['Do not fear, for I am with you; do not be afraid, for I am your God. I will strengthen you; I will surely help you; I will uphold you with My righteous right hand.', 'Isaiah 41:10', 'God’s words to Israel when powerful nations were closing in. Five short promises for whenever you feel outmatched.'],
    ['Even though I walk through the valley of the shadow of death, I will fear no evil, for You are with me.', 'Psalm 23:4', 'David had been a shepherd. He knew the rod drives off wild animals and the staff guides the sheep, so God both protects and leads.'],
    ['For God has not given us a spirit of fear, but of power, love, and self-control.', '2 Timothy 1:7', 'Paul, near the end of his life, encourages his young friend Timothy, who seems to have been timid. Fear isn’t what God put in you.'],
    ['He will never leave you nor forsake you.', 'Deuteronomy 31:6', 'Moses’ farewell to Israel before they faced stronger nations without him. God goes ahead and doesn’t leave.'],
    ['The LORD is my light and my salvation—whom shall I fear?', 'Psalm 27:1', 'David wrote of enemies and false accusers. When God is your light and safety, other threats shrink.'],
    ['When I am afraid, I put my trust in You.', 'Psalm 56:3', 'David wrote this when the Philistines had seized him in Gath. He doesn’t claim to be fearless. He says what he does when he is afraid.'],
    ['If God is for us, who can be against us?', 'Romans 8:31', 'Paul sums up a chapter about God’s love. Opposition is real, but it can’t outweigh the One who is on your side.'],
  ],
  hope: [
    ['For I know the plans I have for you, declares the LORD, plans to prosper you and not to harm you, to give you a future and a hope.', 'Jeremiah 29:11', 'Sent to Israelites taken captive to Babylon. They would wait seventy years, so it isn’t a promise of quick relief, but that God’s plan is still good.'],
    ['And we know that God works all things together for the good of those who love Him.', 'Romans 8:28', 'It doesn’t say everything that happens is good. It says God can use even painful things for the good of those who love Him.'],
    ['His mercies never fail. They are new every morning; great is Your faithfulness!', 'Lamentations 3:22–23', 'Written after Jerusalem was destroyed. In the middle of five poems of grief, the writer remembers that God’s mercy starts fresh each day.'],
    ['Weeping may stay the night, but joy comes in the morning.', 'Psalm 30:5', 'David thanks God for rescuing him from near death. Sorrow is real, but it is a visitor and not the end of the story.', 'Weeping may endure for a night, but joy cometh in the morning.'],
    ['Suffering produces perseverance; perseverance, character; and character, hope.', 'Romans 5:3–4', 'Paul, who had been beaten and jailed, explains how hardship can build you up step by step, ending in hope.'],
    ['Now may the God of hope fill you with all joy and peace as you believe in Him.', 'Romans 15:13', 'Paul’s prayer for a church of very different people learning to get along. Joy and peace come from trusting, not from having it all figured out.'],
    ['The LORD is near to the brokenhearted; He saves the contrite in spirit.', 'Psalm 34:18', 'David wrote this after escaping danger by pretending to be insane. When you are at your lowest, God comes closer.'],
    ['In the world you will have tribulation. But take courage; I have overcome the world!', 'John 16:33', 'Jesus tells His friends this the night before He dies. He doesn’t promise an easy life. He promises that trouble won’t win.'],
    ['Now faith is the assurance of what we hope for and the certainty of what we do not see.', 'Hebrews 11:1', 'It opens a chapter about people who trusted God before they saw results. Faith is being sure of Him, not wishful thinking.'],
  ],
  guidance: [
    ['Trust in the LORD with all your heart, and lean not on your own understanding; in all your ways acknowledge Him, and He will make your paths straight.', 'Proverbs 3:5–6', 'A father’s advice to his son. Use your mind, but don’t rely on it alone. Bring God into every decision and He will show you the way.'],
    ['Your word is a lamp to my feet and a light to my path.', 'Psalm 119:105', 'From the longest psalm, all about God’s word. An oil lamp lit only the next few steps, and that is often how guidance comes.'],
    ['A man’s heart plans his course, but the LORD determines his steps.', 'Proverbs 16:9', 'A proverb of Solomon. Planning is good. Just hold your plans loosely, because God may direct you somewhere better.'],
    ['I will instruct you and teach you the way you should go; I will give you counsel and watch over you.', 'Psalm 32:8', 'David had hidden his guilt and suffered for it. After he confessed, God promised to lead him closely from then on.'],
    ['Now if any of you lacks wisdom, he should ask God, who gives generously to all without finding fault, and it will be given to him.', 'James 1:5', 'James is writing to people going through trials. If you don’t know what to do, ask. God won’t scold you for needing help.'],
    ['Ask, and it will be given to you; seek, and you will find; knock, and the door will be opened to you.', 'Matthew 7:7', 'From the Sermon on the Mount. In the original language it means keep asking, keep seeking, keep knocking. God is a good Father who answers.'],
    ['Commit your way to the LORD; trust in Him, and He will do it.', 'Psalm 37:5', 'David, now old, tells people not to envy those who get ahead by doing wrong. Hand your path to God and be patient.'],
    ['But seek first the kingdom of God and His righteousness, and all these things will be added unto you.', 'Matthew 6:33', 'Jesus had been talking about worrying over food and clothes. Put God first, and the things you need find their place.'],
    ['Commit your works to the LORD and your plans will be achieved.', 'Proverbs 16:3', 'To “commit” is literally to roll the weight onto God. Give Him the work before you start, not only when it goes wrong.'],
  ],
  love: [
    ['Love is patient, love is kind. It does not envy, it does not boast, it is not proud.', '1 Corinthians 13:4–5', 'Often read at weddings, but Paul wrote it to a church that was arguing. Love is how you treat people, especially the difficult ones.'],
    ['A new commandment I give you: Love one another. As I have loved you, so you also must love one another.', 'John 13:34', 'Said at the Last Supper, just after Jesus washed His disciples’ feet. Loving people means serving them.'],
    ['We love because He first loved us.', '1 John 4:19', 'John explains where love comes from. You don’t have to earn God’s love. Yours is a response to His.'],
    ['For God so loved the world that He gave His one and only Son, that everyone who believes in Him shall not perish but have eternal life.', 'John 3:16', 'Jesus said this to Nicodemus, a religious teacher who came to Him at night. The whole Christian message in one sentence.'],
    ['In everything, then, do to others as you would have them do to you.', 'Matthew 7:12', 'Known as the Golden Rule. Before you act, ask how you would want to be treated in their place.'],
    ['A friend loves at all times, and a brother is born for adversity.', 'Proverbs 17:17', 'A proverb of Solomon. Hard times show who your real friends are, and give you the chance to be one.'],
    ['Two are better than one, because they have a good return for their labor. For if one falls down, his companion can lift him up.', 'Ecclesiastes 4:9–10', 'The writer has watched people work themselves to exhaustion alone. Don’t try to do life by yourself.'],
    ['As iron sharpens iron, so one man sharpens another.', 'Proverbs 27:17', 'Iron blades are sharpened against iron. Good friends challenge you and make you better, even when it isn’t comfortable.'],
    ['Carry one another’s burdens, and in this way you will fulfill the law of Christ.', 'Galatians 6:2', 'Paul tells a divided church what following Christ looks like in practice: notice who is struggling and help carry it.'],
    ['Above all, love one another deeply, because love covers over a multitude of sins.', '1 Peter 4:8', 'Peter wrote to believers under pressure. Love doesn’t pretend wrongs never happened. It chooses not to keep bringing them up.'],
    ['If it is possible on your part, live at peace with everyone.', 'Romans 12:18', 'Paul’s advice on dealing with people who treat you badly. You can’t control their side, only yours, so do your part.'],
    ['And what does the LORD require of you but to act justly, to love mercy, and to walk humbly with your God?', 'Micah 6:8', 'People wondered if bigger sacrifices would please God. The prophet’s answer is simple: be fair, be kind, be humble.'],
  ],
  wisdom: [
    ['Guard your heart with all diligence, for from it flow springs of life.', 'Proverbs 4:23', 'A father’s advice to his son. In Hebrew the heart is where you think, want and choose. Watch what you let in, because your life flows out of it.'],
    ['A gentle answer turns away wrath, but a harsh word stirs up anger.', 'Proverbs 15:1', 'A proverb of Solomon for tense moments. Your tone can end an argument or start one.'],
    ['Everyone should be quick to listen, slow to speak, and slow to anger.', 'James 1:19', 'James wrote to people under stress, when tempers run short. Listen first, and most anger has no room to grow.'],
    ['Life and death are in the power of the tongue, and those who love it will eat its fruit.', 'Proverbs 18:21', 'A proverb about the weight of words. What you say can build someone up or break them, and you live with the results too.'],
    ['Do not be conformed to this world, but be transformed by the renewing of your mind.', 'Romans 12:2', 'Paul explains how change happens. It begins with how you think, not with copying what everyone around you does.'],
    ['Whatever is true, whatever is honorable, whatever is right, whatever is pure, whatever is lovely, whatever is admirable—if anything is excellent or praiseworthy—think on these things.', 'Philippians 4:8', 'Written from prison, right after Paul tells them not to be anxious. What you feed your mind shapes how you feel.'],
    ['He who walks with the wise will become wise, but the companion of fools will be destroyed.', 'Proverbs 13:20', 'A proverb about friends. You slowly become like the people you spend your time with, so choose them carefully.'],
    ['The way of a fool is right in his own eyes, but a wise man listens to counsel.', 'Proverbs 12:15', 'A proverb about advice. Being sure you are right isn’t the same as being right, so ask someone you trust.'],
    ['So teach us to number our days, that we may present a heart of wisdom.', 'Psalm 90:12', 'The only psalm credited to Moses. Life is short, and remembering that helps you spend your days on what matters.'],
    ['When pride comes, disgrace follows, but with humility comes wisdom.', 'Proverbs 11:2', 'A proverb of Solomon. Pride stops you from learning. Humility lets you see your mistakes in time to fix them.'],
    ['To everything there is a season, and a time for every purpose under heaven.', 'Ecclesiastes 3:1', 'It begins a famous poem about birth and death, weeping and laughing. Every stage has its time, and the one you are in will pass.'],
  ],
  work: [
    ['Whatever you do, work at it with your whole being, as for the Lord and not for men.', 'Colossians 3:23', 'First written to servants whose work went unnoticed. Do it well even if nobody sees, because God does.'],
    ['Let us not grow weary in well-doing, for in due time we will reap a harvest if we do not give up.', 'Galatians 6:9', 'Paul compares doing good to farming. Nothing seems to happen for a long time after you plant, but the harvest comes to those who don’t quit.', 'Let us not be weary in well doing: for in due season we shall reap, if we faint not.'],
    ['There is profit in all labor, but mere talk leads only to poverty.', 'Proverbs 14:23', 'A proverb of Solomon. Talking about it feels like progress. Only doing it is.'],
    ['Walk in the manner of the ant, O slacker; observe its ways and become wise.', 'Proverbs 6:6', 'The ant has no boss, yet it stores food before winter. Don’t wait to be told. Prepare while you can.'],
    ['For who has despised the day of small things?', 'Zechariah 4:10', 'The people were rebuilding the temple, and the start looked disappointingly small. God was pleased with it. Small beginnings count.'],
    ['Whoever is faithful with very little will also be faithful with much.', 'Luke 16:10', 'Jesus said it after a story about a manager handling someone else’s money. How you treat small responsibilities shows you are ready for bigger ones.'],
    ['The slacker craves yet has nothing, but the soul of the diligent is fully satisfied.', 'Proverbs 13:4', 'A proverb about wanting versus working. Both people have desires, but only the one who works steadily sees them met.'],
    ['For we are God’s workmanship, created in Christ Jesus to do good works, which God prepared in advance as our way of life.', 'Ephesians 2:10', 'Paul had just said you can’t earn God’s love. You were made with care, and there is good work that is yours to do.'],
    ['In the same way, let your light shine before men, that they may see your good deeds and glorify your Father in heaven.', 'Matthew 5:16', 'From the Sermon on the Mount. Let people see the good you do, so that they think of God and not of how great you are.'],
    ['So whether you eat or drink or whatever you do, do it all to the glory of God.', '1 Corinthians 10:31', 'Paul was settling an argument about food. His answer covers everything: even ordinary things can be done for God.'],
    ['I have fought the good fight, I have finished the race, I have kept the faith.', '2 Timothy 4:7', 'Among Paul’s last words before he was executed in Rome. He measures life by staying faithful to the end, not by how easy it was.'],
  ],
  money: [
    ['For where your treasure is, there your heart will be also.', 'Matthew 6:21', 'From the Sermon on the Mount. Look at where your money goes and you will see what you really love.'],
    ['Keep your lives free from the love of money and be content with what you have.', 'Hebrews 13:5', 'Written to Christians who had lost property for their faith. You can be content because God stays, even when money doesn’t.'],
    ['For the love of money is the root of all kinds of evil.', '1 Timothy 6:10', 'Often misquoted as “money is the root of all evil”. Paul says the problem is loving it, which makes people trade away what matters more.'],
    ['One’s life does not consist in the abundance of his possessions.', 'Luke 12:15', 'Jesus’ answer to a man who wanted help fighting his brother over an inheritance. You are worth more than what you own.'],
    ['Dishonest wealth will dwindle, but what is earned through hard work will be multiplied.', 'Proverbs 13:11', 'A proverb of Solomon. Quick or dishonest money slips away. Money built up slowly by work tends to last.'],
    ['The borrower is slave to the lender.', 'Proverbs 22:7', 'A proverb that describes debt plainly. When you owe someone, part of your freedom belongs to them, so borrow with care.'],
    ['The plans of the diligent bring plenty, as surely as haste leads to poverty.', 'Proverbs 21:5', 'A proverb of Solomon. A steady plan beats a shortcut, with money and with most things.'],
    ['God loves a cheerful giver.', '2 Corinthians 9:7', 'Paul was collecting help for poor believers in Jerusalem. Give what you have decided to give, and give it gladly.'],
    ['A generous soul will prosper, and he who refreshes others will himself be refreshed.', 'Proverbs 11:25', 'A proverb of Solomon. Giving doesn’t leave you empty. Generous people find that good comes back to them.'],
    ['He who loves money is never satisfied by money.', 'Ecclesiastes 5:10', 'Written in the voice of a king who had everything. If money is the goal, no amount will ever be enough.'],
    ['What does it profit a man to gain the whole world, yet forfeit his soul?', 'Mark 8:36', 'Jesus had just told His followers what it costs to follow Him. Success isn’t worth it if you lose yourself on the way.'],
  ],
  fresh: [
    ['Therefore if anyone is in Christ, he is a new creation. The old has passed away. Behold, the new has come!', '2 Corinthians 5:17', 'Paul once hunted Christians, so he knew this firsthand. Your past doesn’t get the final word about who you are.'],
    ['Do not call to mind the former things; pay no attention to the things of old. Behold, I am about to do something new.', 'Isaiah 43:18–19', 'Said to exiles in Babylon who kept looking back. God was about to open a road home through the desert, where there was none.'],
    ['Forgetting what is behind and straining toward what is ahead, I press on toward the goal.', 'Philippians 3:13–14', 'Paul had both great achievements and deep regrets. He compares himself to a runner who doesn’t look back.'],
    ['If we confess our sins, He is faithful and just to forgive us our sins and to cleanse us from all unrighteousness.', '1 John 1:9', 'John writes to believers who still mess up. You don’t need to hide it. Be honest with God and He forgives.'],
    ['Create in me a clean heart, O God, and renew a right spirit within me.', 'Psalm 51:10', 'David’s prayer after his affair with Bathsheba and her husband’s death. Even after his worst failure, he asked to begin again.'],
    ['As far as the east is from the west, so far has He removed our transgressions from us.', 'Psalm 103:12', 'David is counting God’s blessings. East and west never meet, and that is how far away your forgiven wrongs are.'],
    ['Therefore, there is now no condemnation for those who are in Christ Jesus.', 'Romans 8:1', 'Paul had just described doing the very things he hated. For those who belong to Christ, guilt is no longer the verdict.'],
    ['Though I have fallen, I will arise; though I sit in darkness, the LORD will be my light.', 'Micah 7:8', 'The prophet speaks for a nation that has fallen. Falling down isn’t the end when God is the one lifting you up.'],
    ['Though a righteous man may fall seven times, he still gets up.', 'Proverbs 24:16', 'A proverb of Solomon. Good people aren’t the ones who never fall. They are the ones who keep getting back up.'],
    ['Be kind and tenderhearted to one another, forgiving each other just as in Christ God forgave you.', 'Ephesians 4:32', 'Paul’s advice on living with other people. You forgive because you have been forgiven, not because they earned it.'],
    ['Bear with one another and forgive any complaint you may have against someone else. Forgive as the Lord forgave you.', 'Colossians 3:13', 'Paul knew that people who live closely together will hurt each other. Forgive as freely as you were forgiven.'],
  ],
}
