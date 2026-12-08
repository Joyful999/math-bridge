'use strict';
// Starter Mathematics lessons for JSS 1-2. Written as a first draft: have a qualified teacher review before relying on them.
const T = (t, b) => ({ section_type: 'content', title: t, body: b });
const E = (t, b) => ({ section_type: 'example', title: t, body: b });
const mc = (prompt, correct, wrong, explanation) => ({ question_type: 'multiple_choice', prompt, explanation, options: [{ option_text: correct, is_correct: true }, ...wrong.map((w) => ({ option_text: w, is_correct: false }))] });
const tf = (prompt, ans, explanation) => ({ question_type: 'true_false', prompt, true_false_answer: ans, explanation });
const sa = (prompt, answers, explanation) => ({ question_type: 'short_answer', prompt, accepted_answers: answers, explanation });

module.exports = [
  { lesson: { title: 'Fractions made simple', subject_slug: 'mathematics', level: 'secondary', class_code: 'JSS1', topic: 'Number & Numeration', duration_minutes: 12,
      description: 'Understand fractions, equivalent fractions and how to compare them.',
      objectives: ['Name the numerator and denominator of a fraction', 'Find equivalent fractions', 'Compare two fractions'],
      introduction: 'A fraction describes part of a whole. If a cake is cut into 4 equal slices and you eat 1, you ate 1/4 of the cake.',
      summary: 'A fraction has a numerator (parts taken) and a denominator (equal parts in the whole). Multiply or divide top and bottom by the same number to get equivalent fractions. Use a common denominator to compare.',
      sections: [
        T('What a fraction means', 'In the fraction 3/4, the denominator 4 tells us the whole is split into 4 equal parts.\n\nThe numerator 3 tells us how many of those parts we are talking about.'),
        E('Example: slices of pizza', 'A pizza is cut into 8 equal slices and you eat 3.\n\nYou ate 3/8 of the pizza. The denominator is 8 and the numerator is 3.'),
        T('Equivalent fractions', 'Equivalent fractions have the same value. Multiply or divide the numerator and the denominator by the same non-zero number.\n\n- 1/2 = 2/4 = 3/6 = 5/10\n- 2/3 = 4/6 (multiplied top and bottom by 2)\n- 6/8 = 3/4 (divided top and bottom by 2)'),
        T('Comparing fractions', 'If the denominators are the same, the fraction with the bigger numerator is bigger.\n\nIf they are different, change both to the same denominator first.\n\nCompare 2/3 and 3/4: the common denominator is 12. 2/3 = 8/12 and 3/4 = 9/12. Since 9/12 is bigger, 3/4 is greater than 2/3.')] },
    quiz: { title: 'Fractions check-up', quiz_type: 'practice', pass_mark: 50, questions: [
      mc('In the fraction 5/8, what is the denominator?', '8', ['5', '13', '3'], 'The denominator is the bottom number: it shows how many equal parts make the whole.'),
      mc('Which fraction is equivalent to 2/3?', '4/6', ['3/4', '2/6', '4/9'], 'Multiply the top and bottom of 2/3 by 2 to get 4/6.'),
      tf('3/4 is greater than 2/3.', true, '3/4 = 9/12 and 2/3 = 8/12.'),
      sa('Write 6/8 in its lowest terms.', ['3/4'], 'Divide the top and bottom by 2.')] } },
  { lesson: { title: 'Solving simple equations', subject_slug: 'mathematics', level: 'secondary', class_code: 'JSS2', topic: 'Algebra', duration_minutes: 15,
      description: 'Learn how to find an unknown value using inverse operations.',
      objectives: ['Explain what an equation is', 'Use inverse operations', 'Solve one-step and two-step equations'],
      introduction: 'An equation says two things are equal. Solving it means finding the value of the unknown letter that makes it true.',
      summary: 'Undo operations using their opposites, doing the same to both sides. Always check your answer by substituting it back.',
      sections: [
        T('What is an equation?', 'In x + 5 = 12, the letter x stands for a number we do not know yet. The equals sign says both sides have the same value.'),
        T('Inverse operations', 'Addition and subtraction undo each other. Multiplication and division undo each other.\n\nWhatever we do to one side, we must do to the other side.'),
        E('Example: one-step equations', 'Solve x + 5 = 12. Subtract 5 from both sides: x = 7.\n\nSolve 3x = 18. Divide both sides by 3: x = 6.'),
        E('Example: two-step equation', 'Solve 2x + 3 = 11.\n\nStep 1: subtract 3 from both sides: 2x = 8.\nStep 2: divide both sides by 2: x = 4.\n\nCheck: 2 × 4 + 3 = 11. Correct.')] },
    quiz: { title: 'Equations check-up', quiz_type: 'practice', pass_mark: 50, questions: [
      mc('Solve x + 9 = 15.', '6', ['24', '9', '15'], 'Subtract 9 from both sides: x = 15 - 9 = 6.'),
      mc('Solve 4x = 28.', '7', ['24', '32', '112'], 'Divide both sides by 4: x = 7.'),
      tf('To undo a subtraction, you add.', true, 'Addition is the inverse of subtraction.'),
      sa('Solve 2x + 3 = 11. What is x?', ['4', 'x=4'], 'Subtract 3 to get 2x = 8, then divide by 2.')] } },
  { lesson: { title: 'Area of rectangles', subject_slug: 'mathematics', level: 'secondary', class_code: 'JSS1', topic: 'Mensuration', duration_minutes: 10,
      description: 'Calculate the area of rectangles in everyday situations.',
      objectives: ['State the formula for the area of a rectangle', 'Use square units', 'Find a missing side when the area is known'],
      introduction: 'Area measures the flat space inside a shape, such as the floor of a room that needs tiles.',
      summary: 'Area of a rectangle = length × width, measured in square units. Perimeter is the distance around and uses ordinary units.',
      sections: [
        T('The formula', 'Area of a rectangle = length × width.\n\nBecause we multiply two lengths, the answer is in square units such as cm² or m².'),
        E('Example: a classroom floor', 'A floor is 8 m long and 5 m wide.\n\nArea = 8 × 5 = 40 m².'),
        T('Area is not perimeter', 'Perimeter is the distance around the shape: 2 × (length + width). Area is the space inside.\n\nFor the 8 m by 5 m floor, the perimeter is 2 × (8 + 5) = 26 m.'),
        E('Finding a missing side', 'A rectangle has area 36 cm² and length 9 cm.\n\nWidth = area ÷ length = 36 ÷ 9 = 4 cm.')] },
    quiz: { title: 'Area check-up', quiz_type: 'practice', pass_mark: 50, questions: [
      mc('What is the area of a rectangle 7 cm long and 3 cm wide?', '21 cm²', ['10 cm²', '21 cm', '20 cm²'], '7 × 3 = 21, in square centimetres.'),
      tf('Area is measured in square units.', true, 'For example cm² or m².'),
      sa('A rectangle has area 36 cm² and length 9 cm. What is its width in cm?', ['4', '4cm'], 'Width = 36 ÷ 9 = 4.')] } },
  { lesson: { title: 'Finding the mean', subject_slug: 'mathematics', level: 'secondary', class_code: 'JSS2', topic: 'Statistics', duration_minutes: 10,
      description: 'Find the average of a set of numbers.',
      objectives: ['State how to calculate the mean', 'Find the mean of a list of numbers'],
      introduction: 'The mean is the "fair share" average: the value each item would have if the total were shared equally.',
      summary: 'Mean = sum of all values ÷ number of values.',
      sections: [
        T('The rule', 'Add all the numbers, then divide by how many numbers there are.\n\nMean = sum ÷ count.'),
        E('Example', 'Find the mean of 4, 6 and 8.\n\nSum = 18. Count = 3. Mean = 18 ÷ 3 = 6.'),
        E('Another example', 'Test scores: 5, 7, 9, 11.\n\nSum = 32. Count = 4. Mean = 32 ÷ 4 = 8.')] },
    quiz: { title: 'Mean check-up', quiz_type: 'practice', pass_mark: 50, questions: [
      mc('What is the mean of 2, 4, 6 and 8?', '5', ['4', '6', '20'], '2 + 4 + 6 + 8 = 20, and 20 ÷ 4 = 5.'),
      mc('What is the mean of 10, 10 and 10?', '10', ['30', '3', '0'], 'The sum is 30 and there are 3 numbers: 30 ÷ 3 = 10.'),
      sa('Find the mean of 3, 5, 7, 9 and 11.', ['7'], 'The sum is 35, and 35 ÷ 5 = 7.')] } },
];
