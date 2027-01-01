import { BREAKFAST, COOKED, mains, PASTA, SHARED, sides, SOUPS, WRAPS } from './common';
import type { Cuisine } from './types';

// Wheat noodles and wrappers often hold egg and oyster sauce is made of oysters, so what to buy says otherwise.
export const chinese: Cuisine = {
  id: 'chinese',
  label: 'Chinese',
  examples: ['Vegetable Fried Rice', 'Kung Pao Chicken with Rice'],
  region: 'chinese',
  ...SHARED,
  ingredients: {
    vegetables: [
      'Bean sprouts', 'Bell pepper', 'Bok choy', 'Broccoli', 'Cabbage', 'Carrot', 'Cilantro', 'Corn', 'Cucumber', 'Eggplant', 'Garlic', 'Ginger', 'Green beans', 'Green peas',
      'Pineapple', 'Shiitake mushrooms', 'Snow peas', 'Spring onion', 'Sweet potato', 'Tomato',
    ],
    dairy: ['Eggs', 'Firm tofu', 'Silken tofu'],
    meat: ['Beef steak', 'Chicken', 'Ground pork', 'Pork shoulder', 'White fish'],
    grains: ['Cornflour', 'Dried red beans', 'Egg-free wheat noodles', 'Flour', 'Rice', 'Rice noodles', 'Rice vermicelli'],
    groceries: [
      'Bamboo shoots', 'Black fungus', 'Chilli bean paste', 'Egg-free dumpling wrappers', 'Egg-free spring roll wrappers', 'Egg-free wonton wrappers', 'Hoisin sauce',
      'Mandarin pancakes', 'Oyster sauce', 'Peanuts', 'Pickled mustard greens', 'Sesame paste', 'Soy sauce', 'Vegetable stock', 'Vegetarian oyster sauce', 'Yeast',
    ],
    staples: ['Dry red chillies', 'Oil', 'Rice vinegar', 'Sesame oil', 'Sichuan peppercorns', 'Sugar', 'White pepper'],
  },
  dishes: [
    ...mains(BREAKFAST, [
      ['Rice Congee with Ginger', 'vegan', 'none', ['Rice', 'Ginger', 'Spring onion', 'Peanuts', 'Soy sauce']],
      ['Sweet Potato Congee', 'vegan', 'none', ['Rice', 'Sweet potato', 'Sugar']],
      ['Red Bean Porridge', 'vegan', 'beans and lentils', ['Dried red beans', 'Rice', 'Sugar']],
      ['Spring Onion Pancakes', 'vegan', 'none', ['Flour', 'Spring onion', 'Oil', 'Soy sauce']],
      ['Steamed Vegetable Buns', 'vegan', 'none', ['Flour', 'Yeast', 'Cabbage', 'Shiitake mushrooms', 'Carrot']],
      ['Savoury Silken Tofu', 'vegan', 'tofu', ['Silken tofu', 'Soy sauce', 'Spring onion', 'Pickled mustard greens']],
      ['Egg and Spring Onion Crepes', 'egg', 'egg', ['Eggs', 'Flour', 'Spring onion', 'Hoisin sauce']],
      ['Chicken Congee', 'meat', 'chicken', ['Rice', 'Chicken', 'Ginger', 'Spring onion']],
    ]),
    ...mains(SOUPS, [
      ['Hot and Sour Tofu Soup', 'vegan', 'tofu', ['Firm tofu', 'Shiitake mushrooms', 'Bamboo shoots', 'Rice vinegar', 'White pepper', 'Vegetable stock']],
      ['Vegetable Noodle Soup', 'vegan', 'none', ['Egg-free wheat noodles', 'Bok choy', 'Shiitake mushrooms', 'Ginger', 'Vegetable stock']],
      ['Tomato Egg Drop Soup', 'egg', 'egg', ['Tomato', 'Eggs', 'Spring onion', 'Cornflour', 'Vegetable stock']],
      ['Pork Wonton Soup', 'meat', 'pork', ['Egg-free wonton wrappers', 'Ground pork', 'Bok choy', 'Ginger', 'Spring onion']],
    ]),
    ...mains(WRAPS, [
      ['Vegetable Spring Rolls', 'vegan', 'none', ['Egg-free spring roll wrappers', 'Cabbage', 'Carrot', 'Rice vermicelli', 'Oil']],
      ['Vegetable Pancake Wraps with Hoisin', 'vegan', 'tofu', ['Mandarin pancakes', 'Firm tofu', 'Cabbage', 'Shiitake mushrooms', 'Hoisin sauce']],
    ]),
    ...mains(PASTA, [
      ['Vegetable Fried Rice', 'vegan', 'none', ['Rice', 'Green peas', 'Carrot', 'Corn', 'Spring onion', 'Soy sauce']],
      ['Vegetable Chow Mein', 'vegan', 'none', ['Egg-free wheat noodles', 'Cabbage', 'Carrot', 'Bean sprouts', 'Soy sauce', 'Vegetarian oyster sauce']],
      ['Cold Sesame Noodles', 'vegan', 'none', ['Egg-free wheat noodles', 'Sesame paste', 'Cucumber', 'Soy sauce', 'Rice vinegar']],
      ['Tofu Rice Noodles', 'vegan', 'tofu', ['Rice noodles', 'Firm tofu', 'Bean sprouts', 'Spring onion', 'Soy sauce']],
      ['Egg Fried Rice', 'egg', 'egg', ['Rice', 'Eggs', 'Green peas', 'Spring onion', 'Soy sauce']],
      ['Beef Rice Noodles', 'meat', 'beef', ['Rice noodles', 'Beef steak', 'Bean sprouts', 'Spring onion', 'Soy sauce']],
      ['Dan Dan Noodles', 'meat', 'pork', ['Egg-free wheat noodles', 'Ground pork', 'Sesame paste', 'Pickled mustard greens', 'Sichuan peppercorns']],
    ]),
    ...mains(COOKED, [
      ['Vegetarian Mapo Tofu with Rice', 'vegan', 'tofu', ['Silken tofu', 'Shiitake mushrooms', 'Chilli bean paste', 'Sichuan peppercorns', 'Spring onion', 'Rice']],
      ['Kung Pao Tofu with Rice', 'vegan', 'tofu', ['Firm tofu', 'Peanuts', 'Bell pepper', 'Dry red chillies', 'Soy sauce', 'Rice']],
      ['Mixed Vegetables and Tofu with Rice', 'vegan', 'tofu', ['Firm tofu', 'Shiitake mushrooms', 'Snow peas', 'Carrot', 'Black fungus', 'Rice']],
      ['Eggplant in Garlic Sauce with Rice', 'vegan', 'none', ['Eggplant', 'Garlic', 'Chilli bean paste', 'Soy sauce', 'Rice']],
      ['Vegetable Dumplings', 'vegan', 'tofu', ['Egg-free dumpling wrappers', 'Cabbage', 'Firm tofu', 'Shiitake mushrooms', 'Ginger']],
      ['Tomato and Egg with Rice', 'egg', 'egg', ['Tomato', 'Eggs', 'Spring onion', 'Rice']],
      ['Kung Pao Chicken with Rice', 'meat', 'chicken', ['Chicken', 'Peanuts', 'Bell pepper', 'Dry red chillies', 'Soy sauce', 'Rice']],
      ['Beef and Broccoli with Rice', 'meat', 'beef', ['Beef steak', 'Broccoli', 'Garlic', 'Oyster sauce', 'Rice']],
      ['Sweet and Sour Pork with Rice', 'meat', 'pork', ['Pork shoulder', 'Pineapple', 'Bell pepper', 'Rice vinegar', 'Sugar', 'Rice']],
      ['Steamed Fish with Ginger and Rice', 'meat', 'fish', ['White fish', 'Ginger', 'Spring onion', 'Soy sauce', 'Rice']],
    ]),
    ...sides([
      ['Garlic Bok Choy', 'vegan', 'none', ['Bok choy', 'Garlic', 'Oil']],
      ['Smashed Cucumber Salad', 'vegan', 'none', ['Cucumber', 'Garlic', 'Rice vinegar', 'Sesame oil']],
      ['Stir-Fried Green Beans', 'vegan', 'none', ['Green beans', 'Garlic', 'Dry red chillies', 'Oil']],
      ['Broccoli with Garlic Sauce', 'vegan', 'none', ['Broccoli', 'Garlic', 'Soy sauce']],
      ['Stir-Fried Cabbage', 'vegan', 'none', ['Cabbage', 'Garlic', 'Dry red chillies', 'Rice vinegar']],
      ['Black Fungus Salad', 'vegan', 'none', ['Black fungus', 'Cilantro', 'Garlic', 'Rice vinegar', 'Sesame oil']],
    ]),
  ],
};
