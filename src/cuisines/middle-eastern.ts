import { BREAKFAST, COOKED, mains, PASTA, SHARED, sides, SOUPS, WRAPS } from './common';
import type { Cuisine } from './types';

export const middleEastern: Cuisine = {
  id: 'middle-eastern',
  label: 'Middle Eastern',
  examples: ['Falafel Wrap', 'Chicken Kabsa'],
  region: 'middle-eastern',
  ...SHARED,
  ingredients: {
    vegetables: [
      'Bell pepper', 'Carrot', 'Cauliflower', 'Celery', 'Cilantro', 'Cucumber', 'Eggplant', 'Garlic', 'Lemon', 'Lettuce', 'Mint leaves', 'Okra', 'Onion', 'Parsley', 'Radish',
      'Red onion', 'Spinach', 'Tomato', 'Zucchini',
    ],
    dairy: ['Butter', 'Eggs', 'Hummus', 'Labneh', 'Vegetarian halloumi', 'Yogurt'],
    meat: ['Chicken', 'Ground lamb', 'White fish'],
    grains: ['Basmati rice', 'Bulgur', 'Couscous', 'Dried macaroni', 'Dried vermicelli', 'Flour', 'Green lentils', 'Red lentils', 'Rice'],
    groceries: ['Canned tomatoes', 'Chickpeas', 'Dates', 'Dried apricots', 'Fava beans', 'Olives', 'Pita bread', 'Raisins', 'Sumac', 'Tahini', 'Vegetable stock', 'Walnuts', 'Yeast', 'Za’atar'],
    staples: ['Cinnamon', 'Cumin', 'Olive oil'],
  },
  dishes: [
    ...mains(BREAKFAST, [
      ['Ful Medames with Pita', 'vegan', 'beans and lentils', ['Fava beans', 'Garlic', 'Lemon', 'Cumin', 'Olive oil', 'Pita bread']],
      ['Hummus with Pita and Vegetables', 'vegan', 'beans and lentils', ['Chickpeas', 'Tahini', 'Lemon', 'Pita bread', 'Cucumber']],
      ['Za’atar Flatbread', 'vegan', 'none', ['Flour', 'Yeast', 'Za’atar', 'Olive oil']],
      ['Labneh with Olives and Pita', 'veg', 'none', ['Labneh', 'Olives', 'Cucumber', 'Mint leaves', 'Pita bread']],
      ['Halloumi with Tomatoes and Pita', 'veg', 'cheese', ['Vegetarian halloumi', 'Tomato', 'Mint leaves', 'Pita bread']],
      ['Yogurt with Dates and Walnuts', 'veg', 'none', ['Yogurt', 'Dates', 'Walnuts', 'Cinnamon']],
      ['Shakshuka', 'egg', 'egg', ['Eggs', 'Canned tomatoes', 'Bell pepper', 'Onion', 'Cumin']],
    ]),
    ...mains(SOUPS, [
      ['Red Lentil Soup with Lemon', 'vegan', 'beans and lentils', ['Red lentils', 'Onion', 'Carrot', 'Cumin', 'Lemon', 'Vegetable stock']],
      ['Vegetable Harira', 'vegan', 'beans and lentils', ['Chickpeas', 'Green lentils', 'Canned tomatoes', 'Celery', 'Cilantro', 'Dried vermicelli', 'Vegetable stock']],
      ['Fattoush', 'vegan', 'none', ['Lettuce', 'Tomato', 'Cucumber', 'Radish', 'Sumac', 'Pita bread']],
      ['Chicken Shawarma Salad', 'meat', 'chicken', ['Chicken', 'Lettuce', 'Cucumber', 'Tomato', 'Yogurt', 'Lemon']],
    ]),
    ...mains(WRAPS, [
      ['Falafel Wrap', 'vegan', 'beans and lentils', ['Chickpeas', 'Parsley', 'Tahini', 'Lettuce', 'Tomato', 'Pita bread']],
      ['Eggplant and Hummus Wrap', 'vegan', 'beans and lentils', ['Eggplant', 'Hummus', 'Tomato', 'Parsley', 'Pita bread']],
      ['Spinach Fatayer', 'vegan', 'none', ['Flour', 'Yeast', 'Spinach', 'Onion', 'Sumac', 'Lemon']],
      ['Chicken Shawarma Wrap', 'meat', 'chicken', ['Chicken', 'Yogurt', 'Garlic', 'Lettuce', 'Pita bread']],
      ['Lamb Flatbread', 'meat', 'lamb', ['Flour', 'Yeast', 'Ground lamb', 'Tomato', 'Parsley']],
    ]),
    ...mains(PASTA, [
      ['Mujaddara', 'vegan', 'beans and lentils', ['Green lentils', 'Rice', 'Onion', 'Cumin', 'Olive oil']],
      ['Couscous with Roast Vegetables', 'vegan', 'beans and lentils', ['Couscous', 'Zucchini', 'Bell pepper', 'Carrot', 'Chickpeas', 'Lemon']],
      ['Koshari', 'vegan', 'beans and lentils', ['Rice', 'Green lentils', 'Dried macaroni', 'Chickpeas', 'Canned tomatoes', 'Onion']],
      ['Bulgur Pilaf with Chickpeas', 'vegan', 'beans and lentils', ['Bulgur', 'Chickpeas', 'Canned tomatoes', 'Onion', 'Vegetable stock']],
      ['Chicken Kabsa', 'meat', 'chicken', ['Basmati rice', 'Chicken', 'Canned tomatoes', 'Carrot', 'Raisins', 'Cinnamon']],
    ]),
    ...mains(COOKED, [
      ['Vegetable Tagine with Couscous', 'vegan', 'beans and lentils', ['Carrot', 'Zucchini', 'Chickpeas', 'Dried apricots', 'Cinnamon', 'Couscous']],
      ['Eggplant and Chickpea Stew with Rice', 'vegan', 'beans and lentils', ['Eggplant', 'Chickpeas', 'Canned tomatoes', 'Onion', 'Rice']],
      ['Rice-Stuffed Zucchini', 'vegan', 'none', ['Zucchini', 'Rice', 'Tomato', 'Mint leaves', 'Parsley', 'Lemon']],
      ['Okra Stew with Rice', 'vegan', 'none', ['Okra', 'Canned tomatoes', 'Garlic', 'Cilantro', 'Rice']],
      ['Lamb Kofta with Rice', 'meat', 'lamb', ['Ground lamb', 'Onion', 'Parsley', 'Yogurt', 'Rice']],
      ['Grilled Chicken Skewers with Rice', 'meat', 'chicken', ['Chicken', 'Yogurt', 'Lemon', 'Garlic', 'Rice']],
      ['Fish in Tahini Sauce with Rice', 'meat', 'fish', ['White fish', 'Tahini', 'Lemon', 'Onion', 'Rice']],
    ]),
    ...sides([
      ['Tabbouleh', 'vegan', 'none', ['Bulgur', 'Parsley', 'Tomato', 'Mint leaves', 'Lemon']],
      ['Baba Ganoush with Pita', 'vegan', 'none', ['Eggplant', 'Tahini', 'Lemon', 'Garlic', 'Pita bread']],
      ['Cucumber and Mint Yogurt', 'veg', 'none', ['Yogurt', 'Cucumber', 'Mint leaves', 'Garlic']],
      ['Chopped Tomato and Cucumber Salad', 'vegan', 'none', ['Tomato', 'Cucumber', 'Red onion', 'Parsley', 'Lemon']],
      ['Roast Cauliflower with Tahini', 'vegan', 'none', ['Cauliflower', 'Tahini', 'Lemon', 'Cumin']],
      ['Vermicelli Rice', 'veg', 'none', ['Rice', 'Dried vermicelli', 'Butter']],
    ]),
  ],
};
