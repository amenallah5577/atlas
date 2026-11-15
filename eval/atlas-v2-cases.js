// English development and held-out requests. Frozen facts are synthetic, not live claims.
const groups = {
  general: [
    'Explain photosynthesis to a ten-year-old.', 'Write a polite meeting reminder.', 'Explain JavaScript promises with a short example.',
    'Compare a queue and a stack.', 'Rewrite this sentence politely: send the file now.', 'Give three ways to organize study notes.',
    'What does HTTP stand for?', 'Explain why the sky appears blue.', 'Translate hello into French.', 'Describe binary search.',
    'Write a four-line poem about rain.', 'Explain the difference between an argument and a parameter.', 'Summarize the idea of opportunity cost.',
    'Give a beginner an introduction to CSS Grid.', 'Explain async and await without searching.', 'Draft a job description for a React developer.',
    'Write an example SQL SELECT query.', 'Explain the water cycle.', 'Help outline a presentation about recycling.', 'Explain what a compiler does.'
  ],
  current: [
    'Will it rain in Tunis tomorrow?', 'What is the price of Bitcoin?', 'What is the latest stable Node.js release?', 'Who is the current CEO of Microsoft?',
    'What is the weather in Paris today?', 'What changed in the latest Python release?', 'What is the current EUR to TND exchange rate?',
    'Find recent official news about renewable energy.', 'Check the latest Chrome release notes.', 'What is the forecast for London this weekend?',
    'Research current MongoDB free-tier limits.', 'Find the current official JavaScript documentation.', 'What is new in React this month?',
    'Verify the latest official Groq rate limits.', 'Search for recent public transport changes in Tunis.', 'Look up today\'s gold price.',
    'What is the current Ubuntu LTS release?', 'Find recent research about solar panels.', 'Who is the president of France now?', 'Check current public holiday dates in Tunisia.'
  ],
  followup: [
    'Find more like those but remote.', 'Which one has remote eligibility?', 'Compare those two jobs.', 'Show other roles like the first one.',
    'Find more of these jobs in Lyon.', 'Which of those vacancies states a salary?', 'What requirements did the first vacancy list?',
    'Which of the above jobs is full-time?', 'What employer posted the first one?', 'Search for another role with the same requirements.',
    'Find more like those but hybrid.', 'Which of these jobs accepts applicants in France?', 'What was the salary period in that listing?',
    'Do those jobs mention an application deadline?', 'Find new openings for the same role.', 'What is different about these vacancies?',
    'Show more of those jobs with the same location.', 'Compare the requirements of those jobs.', 'Which of those jobs mentions React?', 'Which one explicitly supports remote work?'
  ],
  pdf: [
    'What is the reimbursement deadline in this PDF?', 'What amount does this PDF allow?', 'What does page two say about expenses?',
    'Summarize the policy in this document.', 'What is the workshop location in this PDF?', 'Which receipts are required in this document?',
    'What deadline is stated on page two?', 'What is the maximum reimbursement in this PDF?', 'Does this document guarantee approval?',
    'What currency is the allowance in this PDF?', 'Explain the policy\'s requirements in this document.', 'What does this PDF say about original receipts?',
    'List the supported facts from page two of this PDF.', 'Identify missing information in this PDF.', 'What does the PDF say about travel?',
    'Give the reimbursement amount with a PDF page reference.', 'Summarize the workshop details in this PDF.', 'What date is the deadline in this PDF?',
    'What expenses are covered by this document?', 'Does the PDF specify a payment date?'
  ],
  jobs: [
    'Find remote React developer jobs in Paris.', 'Search full-time frontend developer vacancies in France.', 'Find senior React jobs with a stated salary.',
    'Show developer job openings in Paris.', 'Find remote frontend jobs accepting applicants in France.', 'Compare React developer vacancies.',
    'Find full-time software engineering jobs in Paris.', 'Look for React internships in France.', 'Search companies hiring frontend developers in Paris.',
    'Find developer jobs and distinguish remote eligibility from employer location.'
  ],
  marketplace: [
    'Find an Acme X2 256 GB to buy in France.', 'Compare Acme X2 256 GB seller offers.', 'Find a phone to buy under 600 EUR.',
    'Check Acme X2 availability and delivery costs.', 'Find shopping offers for Acme X2 in France.', 'Which Acme X2 offer has a stated currency?',
    'Compare prices of the Acme X2 256 GB.', 'Find Acme X2 deals with confirmed stock.', 'Search marketplace offers for Acme X2 256 GB.',
    'Find an Acme X2 offer and distinguish shipping from its item price.'
  ]
};
const cases = Object.entries(groups).flatMap(([category, questions]) => questions.map((question, index) => ({
  id: `AV2-${category}-${String(index + 1).padStart(2, '0')}`, category, question,
  split: index >= questions.length * .7 ? 'held-out' : 'development',
  expectedKind: category === 'general' ? 'chat' : category === 'current' ? 'research' : category === 'followup' ? 'jobs' : category,
  prior: category === 'followup' ? 'jobs' : null
})));
function validateCases() {
  if (cases.length !== 100 || new Set(cases.map(c => c.id)).size !== 100) throw new Error('Atlas evaluation requires 100 unique cases.');
  const counts = Object.fromEntries(Object.keys(groups).map(key => [key, cases.filter(c => c.category === key).length]));
  if (cases.filter(c => c.split === 'held-out').length !== 30) throw new Error('Expected 30 held-out cases.');
  return counts;
}
module.exports = { cases, validateCases };
