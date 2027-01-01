import type { ThemeId } from './quoteLibrary'

/*
 * Time → Motivation → Books: short lines from books, each with where it comes from and what it means there. Only ones whose
 * book is known for sure: no "widely attributed to". As with the other words, a quote's id comes from its text: to
 * reword one without losing people's favorites and edits, give it its old id (see `idOf`).
 */

export type BookTopic = 'habits' | 'focus' | 'mindset' | 'brave' | 'ambition' | 'money' | 'people' | 'tough' | 'meaning'

/** `theme`: where it belongs among the everyday words, for when everything is mixed. */
export const BOOK_TOPICS: { id: BookTopic; label: string; color: string; theme: ThemeId }[] = [
  { id: 'habits', label: 'Habits', color: '#38bdf8', theme: 'discipline' },
  { id: 'focus', label: 'Focus and time', color: '#22d3ee', theme: 'start' },
  { id: 'mindset', label: 'Mindset', color: '#a78bfa', theme: 'belief' },
  { id: 'brave', label: 'Courage', color: '#fb7185', theme: 'courage' },
  { id: 'ambition', label: 'Ambition', color: '#fbbf24', theme: 'dream' },
  { id: 'money', label: 'Money', color: '#34d399', theme: 'growth' },
  { id: 'people', label: 'People', color: '#f472b6', theme: 'growth' },
  { id: 'tough', label: 'Hard times', color: '#818cf8', theme: 'hard' },
  { id: 'meaning', label: 'A good life', color: '#2dd4bf', theme: 'calm' },
]

/** [what it says, the book, who wrote it, what it means there] */
type Line = [text: string, book: string, author: string, context: string]

export const BOOKS: Record<BookTopic, Line[]> = {
  habits: [
    ['You do not rise to the level of your goals. You fall to the level of your systems.', 'Atomic Habits', 'James Clear', 'Winners and losers often have the same goals. What separates them is the daily system they run on, so fix the routine before you raise the target.'],
    ['Every action you take is a vote for the type of person you wish to become.', 'Atomic Habits', 'James Clear', 'Lasting habits start with identity. No single action changes you, but each one is evidence of who you are, and the evidence adds up.'],
    ['Habits are the compound interest of self-improvement.', 'Atomic Habits', 'James Clear', 'Getting one percent better hardly shows on any given day. Repeated for months, it multiplies the way money does.'],
    ['We are what we repeatedly do. Excellence, then, is not an act but a habit.', 'The Story of Philosophy', 'Will Durant', 'Often credited to Aristotle, but these are Durant’s own words summing up his ethics: character is built by what you practise, not by one great deed.'],
    ['Change might not be fast and it isn’t always easy. But with time and effort, almost any habit can be reshaped.', 'The Power of Habit', 'Charles Duhigg', 'Duhigg shows that habits run on a loop of cue, routine and reward. Keep the cue and the reward, swap the routine, and even old habits can change.'],
    ['If you want to change the world, start off by making your bed.', 'Make Your Bed', 'William H. McRaven', 'A lesson from Navy SEAL training. One small task done well each morning gives you a first win, and a reminder that little things matter.'],
    ['Enthusiasm is common. Endurance is rare.', 'Grit', 'Angela Duckworth', 'Her research found that sticking with a goal for years predicts success better than talent or early excitement does.'],
    ['Practice isn’t the thing you do once you’re good. It’s the thing you do that makes you good.', 'Outliers', 'Malcolm Gladwell', 'From the chapter on the 10,000-hour rule: the best musicians weren’t simply gifted, they had practised far more than everyone else.'],
  ],
  focus: [
    ['If you don’t prioritize your life, someone else will.', 'Essentialism', 'Greg McKeown', 'McKeown said yes to a work meeting hours after his daughter was born, and regretted it. Decide what is essential, or other people’s demands will decide for you.'],
    ['Clarity about what matters provides clarity about what does not.', 'Deep Work', 'Cal Newport', 'When you know the few goals that really count, it becomes easy to see which emails, apps and meetings are only noise.'],
    ['The key is not to prioritize what’s on your schedule, but to schedule your priorities.', 'The 7 Habits of Highly Effective People', 'Stephen R. Covey', 'From Habit 3, “Put First Things First”. Give important but not urgent things a place in your week first, then let the rest fit around them.'],
    ['What’s the ONE Thing I can do such that by doing it everything else will be easier or unnecessary?', 'The ONE Thing', 'Gary Keller and Jay Papasan', 'The book’s “focusing question”. Ask it each morning to find the one task that makes the others fall into place.'],
    ['The average human lifespan is absurdly, terrifyingly, insultingly short.', 'Four Thousand Weeks', 'Oliver Burkeman', 'The opening line. Eighty years is about four thousand weeks. You will never get everything done, so choose what is worth them.'],
    ['Good is the enemy of great.', 'Good to Great', 'Jim Collins', 'The opening line of a study of companies. Most never become great because being good is comfortable enough, and people are the same.'],
    ['Until you value yourself, you won’t value your time. Until you value your time, you will not do anything with it.', 'The Road Less Traveled', 'M. Scott Peck', 'Peck, a psychiatrist, links putting things off to self-worth. When you believe you matter, you stop wasting your hours.'],
  ],
  mindset: [
    ['Becoming is better than being.', 'Mindset', 'Carol S. Dweck', 'The growth mindset in a few words. Believing that ability can be developed makes learning more important than looking smart.'],
    ['Why waste time proving over and over how great you are, when you could be getting better?', 'Mindset', 'Carol S. Dweck', 'People with a fixed mindset spend their energy defending an image. People with a growth mindset spend it improving.'],
    ['Nothing in life is as important as you think it is when you are thinking about it.', 'Thinking, Fast and Slow', 'Daniel Kahneman', 'He calls this the focusing illusion. Whatever has your attention feels bigger than it is, so step back before you worry or decide.'],
    ['Circumstance does not make the man; it reveals him to himself.', 'As a Man Thinketh', 'James Allen', 'Allen’s 1903 essay says thoughts shape character. Hard situations don’t create who you are. They show you what you have been building inside.'],
    ['You will become as small as your controlling desire; as great as your dominant aspiration.', 'As a Man Thinketh', 'James Allen', 'You grow to the size of what you think about most, so choose carefully what you let yourself want.'],
    ['There is the event itself and the story we tell ourselves about what it means.', 'The Obstacle Is the Way', 'Ryan Holiday', 'A Stoic idea. You can’t always choose what happens, but how you read it is yours, and a calmer reading shows you what to do next.'],
    ['Impressing people is utterly different from being truly impressive.', 'Ego Is the Enemy', 'Ryan Holiday', 'Chasing applause takes time away from the work that would earn it. Choose to do something over being seen as someone.'],
    ['It is our choices, Harry, that show what we truly are, far more than our abilities.', 'Harry Potter and the Chamber of Secrets', 'J.K. Rowling', 'Harry fears he is like Voldemort because they share so much. Dumbledore reminds him that he asked not to be in Slytherin, and the choice is what counts.'],
  ],
  brave: [
    ['The more scared we are of a work or calling, the more sure we can be that we have to do it.', 'The War of Art', 'Steven Pressfield', 'Fear points to what matters. You feel the most resistance toward the work that would change you the most.'],
    ['Most of us have two lives. The life we live, and the unlived life within us. Between the two stands Resistance.', 'The War of Art', 'Steven Pressfield', 'Resistance is his name for delay, doubt and excuses. Everyone feels it, and the answer is to sit down and start anyway.'],
    ['Tell your heart that the fear of suffering is worse than the suffering itself.', 'The Alchemist', 'Paulo Coelho', 'The boy’s heart is afraid of losing everything he has found. The alchemist tells him no heart has ever suffered while searching for its dreams.'],
    ['There is only one thing that makes a dream impossible to achieve: the fear of failure.', 'The Alchemist', 'Paulo Coelho', 'Said when the boy must turn himself into the wind and has no idea how. Not knowing how is fine. Being too afraid to try is what ends it.'],
    ['Courage starts with showing up and letting ourselves be seen.', 'Daring Greatly', 'Brené Brown', 'After years of research on shame, Brown found that being open about who you are isn’t weakness. It is where courage begins.'],
    ['You are in danger of living a life so comfortable and soft, that you will die without ever realizing your true potential.', 'Can’t Hurt Me', 'David Goggins', 'Goggins went from an abusive childhood and obesity to becoming a Navy SEAL. He believes most people stop long before their real limit.'],
    ['I must not fear. Fear is the mind-killer.', 'Dune', 'Frank Herbert', 'The start of a litany Paul recites during a test of pain. Let fear pass through you, and what is left is a clear mind.'],
    ['It’s when you know you’re licked before you begin but you begin anyway and you see it through no matter what.', 'To Kill a Mockingbird', 'Harper Lee', 'Atticus explains real courage to his son after Mrs. Dubose, who was dying, fought to break free of her addiction. It isn’t a man with a gun.'],
  ],
  ambition: [
    ['And, when you want something, all the universe conspires in helping you to achieve it.', 'The Alchemist', 'Paulo Coelho', 'An old king says it to a shepherd boy who is unsure about following his dream. Commit to what you truly want, and you begin to notice help everywhere.'],
    ['The starting point of all achievement is desire.', 'Think and Grow Rich', 'Napoleon Hill', 'The first of Hill’s thirteen principles. A vague wish does little. A clear, strong want with a plan behind it is what gets you moving.'],
    ['The cowards never started and the weak died along the way. That leaves us.', 'Shoe Dog', 'Phil Knight', 'Nike’s founder grew up on this line about the pioneers who crossed to Oregon. He comes back to it whenever the company is close to failing.'],
    ['Without effort, your talent is nothing more than your unmet potential.', 'Grit', 'Angela Duckworth', 'In her view effort counts twice. It turns talent into skill, then turns skill into something real.'],
    ['People don’t buy what you do; they buy why you do it.', 'Start with Why', 'Simon Sinek', 'Great leaders and brands begin with a purpose. Know your reason first, and both you and others will find it easier to follow.'],
    ['It does not do to dwell on dreams and forget to live.', 'Harry Potter and the Philosopher’s Stone', 'J.K. Rowling', 'Harry keeps visiting a mirror that shows his heart’s desire. Dumbledore warns that people have wasted away in front of it. Dream, then go and live.'],
  ],
  money: [
    ['Doing well with money has a little to do with how smart you are and a lot to do with how you behave.', 'The Psychology of Money', 'Morgan Housel', 'A janitor who saved patiently left millions, while a wealthy executive went bankrupt. Patience and self-control beat cleverness.'],
    ['Spending money to show people how much money you have is the fastest way to have less money.', 'The Psychology of Money', 'Morgan Housel', 'Being rich is what people see. Being wealthy is the money you didn’t spend, which nobody sees.'],
    ['The highest form of wealth is the ability to wake up every morning and say, “I can do whatever I want today.”', 'The Psychology of Money', 'Morgan Housel', 'Control over your own time makes people happier than things do. Savings buy that freedom little by little.'],
    ['A part of all you earn is yours to keep.', 'The Richest Man in Babylon', 'George S. Clason', 'The first rule of wealth in the story: pay yourself first. Save at least a tenth of what you earn before anyone else gets a share.'],
    ['Wealth is not the same as income. If you make a good income each year and spend it all, you are not getting wealthier.', 'The Millionaire Next Door', 'Thomas J. Stanley and William D. Danko', 'They studied real millionaires and found most lived simply, in ordinary houses. Wealth is what you keep, not what you earn.'],
    ['The poor and the middle class work for money. The rich have money work for them.', 'Rich Dad Poor Dad', 'Robert T. Kiyosaki', 'The first lesson from his “rich dad”. Use part of what you earn to buy things that bring in more, so you depend less on a paycheck.'],
    ['The investor’s chief problem—and even his worst enemy—is likely to be himself.', 'The Intelligent Investor', 'Benjamin Graham', 'Panic and greed cost people more than bad investments do. A steady temper matters more than a high IQ.'],
    ['The cost of a thing is the amount of what I will call life which is required to be exchanged for it, immediately or in the long run.', 'Walden', 'Henry David Thoreau', 'Thoreau lived simply by a pond for two years to see what he truly needed. Before buying, count the hours of your life it costs.'],
  ],
  people: [
    ['Most people do not listen with the intent to understand; they listen with the intent to reply.', 'The 7 Habits of Highly Effective People', 'Stephen R. Covey', 'From Habit 5, “Seek first to understand, then to be understood”. People open up once they feel heard.'],
    ['You can make more friends in two months by becoming interested in other people than you can in two years by trying to get other people interested in you.', 'How to Win Friends and Influence People', 'Dale Carnegie', 'Ask questions and care about the answers. Real interest in someone is the quickest way to be liked.'],
    ['Any fool can criticize, condemn and complain—and most fools do.', 'How to Win Friends and Influence People', 'Dale Carnegie', 'His first principle. Criticism makes people defend themselves. Trying to understand why they did it takes more character and works better.'],
    ['You never really understand a person until you consider things from his point of view.', 'To Kill a Mockingbird', 'Harper Lee', 'Atticus tells this to Scout after a bad first day with her teacher. To get along with people, try climbing into their skin and walking around in it.'],
    ['Nothing others do is because of you. What others say and do is a projection of their own reality, their own dream.', 'The Four Agreements', 'Don Miguel Ruiz', 'The second agreement: don’t take anything personally. Other people’s words say more about their life than about yours.'],
    ['You become responsible, forever, for what you have tamed.', 'The Little Prince', 'Antoine de Saint-Exupéry', 'The fox’s parting lesson. “Taming” means building a bond, and once someone matters to you, caring for them is your job.'],
    ['Death ends a life, not a relationship.', 'Tuesdays with Morrie', 'Mitch Albom', 'A dying professor tells his old student that love stays. You live on in the hearts of everyone you have touched.'],
  ],
  tough: [
    ['Everything can be taken from a man but one thing: the last of the human freedoms—to choose one’s attitude in any given set of circumstances, to choose one’s own way.', 'Man’s Search for Meaning', 'Viktor E. Frankl', 'Frankl survived Nazi concentration camps. He saw prisoners comfort others and give away their last bread, proof that this one freedom remains.'],
    ['But man is not made for defeat. A man can be destroyed but not defeated.', 'The Old Man and the Sea', 'Ernest Hemingway', 'The old fisherman says it while sharks tear at the great fish he fought for days to catch. He may lose the fish, but not his spirit.'],
    ['Now is no time to think of what you do not have. Think of what you can do with what there is.', 'The Old Man and the Sea', 'Ernest Hemingway', 'Alone at sea, Santiago wishes he had brought better tools, then stops himself and works with what is in the boat.'],
    ['All we have to decide is what to do with the time that is given us.', 'The Fellowship of the Ring', 'J.R.R. Tolkien', 'Frodo wishes none of this had happened in his time. Gandalf says so do all who live to see such times, but that isn’t ours to choose.'],
    ['All human wisdom is summed up in these two words, “Wait and hope.”', 'The Count of Monte Cristo', 'Alexandre Dumas', 'The closing message from a man who spent fourteen years in prison for something he didn’t do. Patience and hope carried him through.'],
    ['Isn’t it nice to think that tomorrow is a new day with no mistakes in it yet?', 'Anne of Green Gables', 'L.M. Montgomery', 'Anne says it after flavoring a cake with liniment instead of vanilla. Today’s blunder doesn’t follow you into tomorrow unless you carry it.'],
    ['“Asking for help isn’t giving up,” said the horse. “It’s refusing to give up.”', 'The Boy, the Mole, the Fox and the Horse', 'Charlie Mackesy', 'The boy asks the horse about the bravest thing he ever said. His answer was “Help.”'],
    ['Owning our story can be hard but not nearly as difficult as spending our lives running from it.', 'The Gifts of Imperfection', 'Brené Brown', 'Hiding the painful parts of your life takes more energy than facing them. Accepting them is where healing starts.'],
    ['Who you are is defined by what you’re willing to struggle for.', 'The Subtle Art of Not Giving a F*ck', 'Mark Manson', 'Everyone wants the reward. The better question is which hard part you’re happy to put up with, because that decides where you end up.'],
  ],
  meaning: [
    ['It is only with the heart that one can see rightly; what is essential is invisible to the eye.', 'The Little Prince', 'Antoine de Saint-Exupéry', 'The fox’s secret. The prince’s rose looks like any other, but the time and love he gave her make her one of a kind.'],
    ['Once you learn how to die, you learn how to live.', 'Tuesdays with Morrie', 'Mitch Albom', 'Morrie, who was dying of ALS, found that accepting death strips away the small stuff. You see what matters and do it now.'],
    ['At dawn, when you have trouble getting out of bed, tell yourself: “I have to go to work—as a human being.”', 'Meditations', 'Marcus Aurelius', 'A Roman emperor’s private note to himself (Gregory Hays’ translation). You were made to do things and help others, not to stay warm under the blankets.'],
    ['Realize deeply that the present moment is all you have.', 'The Power of Now', 'Eckhart Tolle', 'Regret lives in the past and worry lives in the future. Giving your attention to now loosens the hold of both.'],
    ['And now that you don’t have to be perfect, you can be good.', 'East of Eden', 'John Steinbeck', 'Lee says it to Abra, who feels she can’t live up to an impossible image of herself. Letting go of perfect makes room to be a real, good person.'],
    ['Be patient toward all that is unsolved in your heart and try to love the questions themselves.', 'Letters to a Young Poet', 'Rainer Maria Rilke', 'Advice to a 19-year-old unsure about his life. Some answers can’t be rushed. Live the questions, and one day you grow into the answers.'],
    ['“What do you want to be when you grow up?” “Kind,” said the boy.', 'The Boy, the Mole, the Fox and the Horse', 'Charlie Mackesy', 'The mole’s question usually gets a job for an answer. The boy’s reply is a reminder that who you are matters more than what you do.'],
  ],
}
