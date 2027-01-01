import { BREAKFAST, COOKED, mains, PASTA, SHARED, sides, SOUPS, WRAPS } from './common';
import type { Cuisine } from './types';

/** Plain home cooking of no one country. */
export const everyday: Cuisine = {
  id: 'everyday',
  label: 'Simple home cooking',
  examples: ['Tomato Soup with Bread', 'Roast Chicken with Potatoes'],
  region: 'home-cooking',
  whenSkipped: true,
  ...SHARED,
  ingredients: {
    vegetables: [
      'Apple', 'Avocado', 'Baking potatoes', 'Banana', 'Bell pepper', 'Berries', 'Broccoli', 'Cabbage', 'Carrot', 'Cauliflower', 'Celery', 'Cucumber', 'Garlic',
      'Green beans', 'Green peas', 'Leek', 'Lemon', 'Lettuce', 'Mushrooms', 'Onion', 'Potato', 'Red onion', 'Spinach', 'Sweet potato', 'Tomato', 'Zucchini',
    ],
    dairy: ['Butter', 'Cream', 'Eggs', 'Firm tofu', 'Hummus', 'Milk', 'Vegetarian cheddar', 'Yogurt'],
    meat: ['Beef stewing steak', 'Chicken', 'White fish'],
    grains: ['Dried macaroni', 'Dried penne', 'Flour', 'Green lentils', 'Muesli', 'Quinoa', 'Red lentils', 'Rice', 'Rolled oats'],
    groceries: [
      'Bread', 'Canned tomatoes', 'Canned tuna', 'Chickpeas', 'Honey', 'Kidney beans', 'Peanut butter', 'Soy sauce', 'Vegetable stock', 'Vegetarian baked beans', 'White beans',
    ],
    staples: ['Cumin', 'Oil', 'Olive oil'],
  },
  dishes: [
    ...mains(BREAKFAST, [
      ['Porridge with Banana', 'veg', 'none', ['Rolled oats', 'Milk', 'Banana', 'Honey']],
      ['Muesli with Yogurt', 'veg', 'none', ['Muesli', 'Yogurt', 'Apple']],
      ['Avocado Toast', 'veg', 'none', ['Bread', 'Avocado', 'Lemon']],
      ['Peanut Butter and Banana Toast', 'veg', 'none', ['Bread', 'Peanut butter', 'Banana']],
      ['Cheese and Tomato Toast', 'veg', 'cheese', ['Bread', 'Vegetarian cheddar', 'Tomato']],
      ['Yogurt and Fruit Bowl', 'veg', 'none', ['Yogurt', 'Berries', 'Banana', 'Honey']],
      ['Beans on Toast', 'veg', 'beans and lentils', ['Bread', 'Vegetarian baked beans', 'Butter']],
      ['Scrambled Eggs on Toast', 'egg', 'egg', ['Eggs', 'Bread', 'Butter', 'Milk']],
    ]),
    ...mains(SOUPS, [
      ['Tomato Soup with Bread', 'veg', 'none', ['Tomato', 'Onion', 'Garlic', 'Vegetable stock', 'Cream', 'Bread']],
      ['Lentil and Carrot Soup', 'vegan', 'beans and lentils', ['Red lentils', 'Carrot', 'Onion', 'Celery', 'Vegetable stock']],
      ['Leek and Potato Soup', 'veg', 'none', ['Leek', 'Potato', 'Onion', 'Butter', 'Vegetable stock', 'Cream']],
      ['Chickpea Salad', 'vegan', 'beans and lentils', ['Chickpeas', 'Cucumber', 'Tomato', 'Red onion', 'Lemon', 'Olive oil']],
      ['Chicken and Vegetable Soup', 'meat', 'chicken', ['Chicken', 'Carrot', 'Celery', 'Onion', 'Potato']],
    ]),
    ...mains(WRAPS, [
      ['Grilled Cheese Sandwich', 'veg', 'cheese', ['Bread', 'Vegetarian cheddar', 'Butter']],
      ['Hummus and Salad Sandwich', 'veg', 'beans and lentils', ['Bread', 'Hummus', 'Cucumber', 'Carrot', 'Lettuce']],
      ['Tuna Sandwich', 'meat', 'fish', ['Bread', 'Canned tuna', 'Yogurt', 'Cucumber']],
    ]),
    ...mains(PASTA, [
      ['Macaroni Cheese', 'veg', 'cheese', ['Dried macaroni', 'Vegetarian cheddar', 'Milk', 'Butter', 'Flour']],
      ['Vegetable Pasta Bake', 'veg', 'cheese', ['Dried penne', 'Zucchini', 'Bell pepper', 'Canned tomatoes', 'Vegetarian cheddar']],
      ['Quinoa and Roast Vegetable Bowl', 'vegan', 'beans and lentils', ['Quinoa', 'Sweet potato', 'Bell pepper', 'Chickpeas', 'Olive oil']],
      ['Tofu Rice Bowl', 'vegan', 'tofu', ['Rice', 'Firm tofu', 'Carrot', 'Cucumber', 'Soy sauce']],
    ]),
    ...mains(COOKED, [
      ['Vegetable and Bean Stew', 'vegan', 'beans and lentils', ['Potato', 'Carrot', 'Celery', 'White beans', 'Canned tomatoes', 'Vegetable stock']],
      ['Vegetable Stir-Fry with Rice', 'vegan', 'none', ['Broccoli', 'Bell pepper', 'Carrot', 'Garlic', 'Soy sauce', 'Rice']],
      ['Lentil Cottage Pie', 'veg', 'beans and lentils', ['Green lentils', 'Carrot', 'Onion', 'Potato', 'Butter', 'Vegetable stock']],
      ['Rice and Bean Stuffed Peppers', 'veg', 'beans and lentils', ['Bell pepper', 'Rice', 'Kidney beans', 'Vegetarian cheddar', 'Cumin']],
      ['Cauliflower Cheese', 'veg', 'cheese', ['Cauliflower', 'Vegetarian cheddar', 'Milk', 'Butter', 'Flour']],
      ['Baked Potato with Beans', 'veg', 'beans and lentils', ['Baking potatoes', 'Vegetarian baked beans', 'Vegetarian cheddar']],
      ['Vegetable Omelette with Potatoes', 'egg', 'egg', ['Eggs', 'Bell pepper', 'Spinach', 'Potato']],
      ['Roast Chicken with Potatoes', 'meat', 'chicken', ['Chicken', 'Potato', 'Carrot', 'Lemon']],
      ['Baked Fish with Potatoes', 'meat', 'fish', ['White fish', 'Potato', 'Lemon', 'Butter']],
      ['Beef Stew', 'meat', 'beef', ['Beef stewing steak', 'Carrot', 'Onion', 'Potato', 'Celery']],
    ]),
    ...sides([
      ['Green Salad', 'vegan', 'none', ['Lettuce', 'Cucumber', 'Lemon', 'Olive oil']],
      ['Steamed Broccoli', 'vegan', 'none', ['Broccoli', 'Lemon', 'Olive oil']],
      ['Roast Potatoes', 'vegan', 'none', ['Potato', 'Garlic', 'Oil']],
      ['Roast Carrots', 'vegan', 'none', ['Carrot', 'Olive oil', 'Cumin']],
      ['Buttered Peas', 'veg', 'none', ['Green peas', 'Butter']],
      ['Green Beans with Garlic', 'vegan', 'none', ['Green beans', 'Garlic', 'Olive oil']],
      ['Yogurt Coleslaw', 'veg', 'none', ['Cabbage', 'Carrot', 'Yogurt', 'Lemon']],
      ['Garlic Mushrooms', 'veg', 'none', ['Mushrooms', 'Garlic', 'Butter']],
    ]),
  ],
};
