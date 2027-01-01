import { BREAKFAST, COOKED, mains, PASTA, SHARED, sides, SOUPS, WRAPS } from './common';
import type { Cuisine } from './types';

// Flour tortillas and refried beans are often made with lard and Mexican rice with chicken stock, so what to buy says otherwise.
export const mexican: Cuisine = {
  id: 'mexican',
  label: 'Mexican',
  examples: ['Bean and Rice Burrito', 'Chicken Tacos'],
  region: 'mexican',
  ...SHARED,
  ingredients: {
    vegetables: [
      'Avocado', 'Bell pepper', 'Cabbage', 'Carrot', 'Cilantro', 'Corn', 'Garlic', 'Green peas', 'Jalapeño', 'Lettuce', 'Lime', 'Mango', 'Mushrooms', 'Onion', 'Orange',
      'Pineapple', 'Poblano peppers', 'Radish', 'Red onion', 'Sweet potato', 'Tomato',
    ],
    dairy: ['Eggs', 'Milk', 'Sour cream', 'Vegetarian cheddar', 'Vegetarian queso fresco'],
    meat: ['Beef steak', 'Chicken', 'Pork shoulder', 'Shrimp', 'White fish'],
    grains: ['Dried pinto beans', 'Dried vermicelli', 'Rice'],
    groceries: [
      'Black beans', 'Bread', 'Canned tomatoes', 'Chipotle in adobo', 'Corn tortillas', 'Flour tortillas (no lard)', 'Hominy', 'Kidney beans', 'Mole paste', 'Raisins',
      'Refried beans (no lard)', 'Salsa verde', 'Tortilla chips', 'Tostadas', 'Vegetable stock', 'Vegetarian enchilada sauce',
    ],
    staples: ['Chilli powder', 'Cinnamon', 'Cumin', 'Oil', 'Sugar'],
  },
  dishes: [
    ...mains(BREAKFAST, [
      ['Chilaquiles with Salsa Verde', 'veg', 'cheese', ['Corn tortillas', 'Salsa verde', 'Vegetarian queso fresco', 'Sour cream', 'Onion']],
      ['Molletes', 'veg', 'beans and lentils', ['Bread', 'Refried beans (no lard)', 'Vegetarian cheddar', 'Tomato', 'Cilantro']],
      ['Bean and Cheese Breakfast Tacos', 'veg', 'beans and lentils', ['Corn tortillas', 'Refried beans (no lard)', 'Vegetarian queso fresco', 'Jalapeño']],
      ['Avocado and Black Bean Toast', 'veg', 'beans and lentils', ['Bread', 'Avocado', 'Black beans', 'Lime']],
      ['Fruit with Lime and Chilli', 'vegan', 'none', ['Mango', 'Pineapple', 'Lime', 'Chilli powder']],
      ['Arroz con Leche', 'veg', 'none', ['Rice', 'Milk', 'Raisins', 'Cinnamon', 'Sugar']],
      ['Huevos Rancheros', 'egg', 'egg', ['Eggs', 'Corn tortillas', 'Black beans', 'Canned tomatoes', 'Jalapeño']],
      ['Egg and Bean Breakfast Burrito', 'egg', 'egg', ['Eggs', 'Flour tortillas (no lard)', 'Black beans', 'Vegetarian cheddar']],
    ]),
    ...mains(SOUPS, [
      ['Vegetable Tortilla Soup', 'vegan', 'none', ['Corn tortillas', 'Canned tomatoes', 'Corn', 'Avocado', 'Lime', 'Vegetable stock']],
      ['Black Bean Soup', 'vegan', 'beans and lentils', ['Black beans', 'Onion', 'Garlic', 'Cumin', 'Cilantro', 'Vegetable stock']],
      ['Corn and Black Bean Salad', 'vegan', 'beans and lentils', ['Corn', 'Black beans', 'Bell pepper', 'Cilantro', 'Lime']],
      ['Chicken Pozole Verde', 'meat', 'chicken', ['Hominy', 'Chicken', 'Salsa verde', 'Radish', 'Cabbage']],
    ]),
    ...mains(WRAPS, [
      ['Cheese and Pepper Quesadillas', 'veg', 'cheese', ['Flour tortillas (no lard)', 'Vegetarian cheddar', 'Bell pepper']],
      ['Mushroom Tacos', 'vegan', 'none', ['Corn tortillas', 'Mushrooms', 'Onion', 'Cilantro', 'Lime']],
      ['Bean and Rice Burrito', 'veg', 'beans and lentils', ['Flour tortillas (no lard)', 'Refried beans (no lard)', 'Rice', 'Lettuce', 'Vegetarian cheddar']],
      ['Bean Tostadas', 'veg', 'beans and lentils', ['Tostadas', 'Refried beans (no lard)', 'Lettuce', 'Vegetarian queso fresco']],
      ['Chicken Tacos', 'meat', 'chicken', ['Corn tortillas', 'Chicken', 'Onion', 'Cilantro', 'Lime']],
      ['Fish Tacos', 'meat', 'fish', ['Corn tortillas', 'White fish', 'Cabbage', 'Sour cream', 'Lime']],
    ]),
    ...mains(PASTA, [
      ['Black Bean Burrito Bowl', 'vegan', 'beans and lentils', ['Rice', 'Black beans', 'Corn', 'Avocado', 'Tomato', 'Lime']],
      ['Mexican Rice with Vegetables', 'vegan', 'none', ['Rice', 'Canned tomatoes', 'Carrot', 'Green peas', 'Onion', 'Vegetable stock']],
      ['Fideo Seco', 'veg', 'none', ['Dried vermicelli', 'Canned tomatoes', 'Chipotle in adobo', 'Sour cream', 'Avocado', 'Vegetable stock']],
      ['Arroz con Pollo', 'meat', 'chicken', ['Rice', 'Chicken', 'Canned tomatoes', 'Bell pepper', 'Green peas']],
    ]),
    ...mains(COOKED, [
      ['Cheese Enchiladas', 'veg', 'cheese', ['Corn tortillas', 'Vegetarian enchilada sauce', 'Vegetarian cheddar', 'Onion']],
      ['Sweet Potato and Bean Chilli', 'vegan', 'beans and lentils', ['Sweet potato', 'Kidney beans', 'Canned tomatoes', 'Onion', 'Cumin', 'Chilli powder']],
      ['Stuffed Poblano Peppers', 'veg', 'cheese', ['Poblano peppers', 'Rice', 'Corn', 'Vegetarian queso fresco']],
      ['Vegetable Fajitas', 'vegan', 'none', ['Bell pepper', 'Mushrooms', 'Onion', 'Avocado', 'Flour tortillas (no lard)', 'Lime']],
      ['Beef Fajitas', 'meat', 'beef', ['Beef steak', 'Bell pepper', 'Onion', 'Flour tortillas (no lard)', 'Lime']],
      ['Chicken Mole with Rice', 'meat', 'chicken', ['Chicken', 'Mole paste', 'Rice', 'Onion']],
      ['Pork Carnitas with Tortillas', 'meat', 'pork', ['Pork shoulder', 'Orange', 'Corn tortillas', 'Red onion', 'Cilantro']],
      ['Garlic Shrimp with Rice', 'meat', 'fish', ['Shrimp', 'Garlic', 'Lime', 'Rice']],
    ]),
    ...sides([
      ['Guacamole with Tortilla Chips', 'vegan', 'none', ['Avocado', 'Lime', 'Onion', 'Cilantro', 'Tortilla chips']],
      ['Refried Beans', 'vegan', 'beans and lentils', ['Dried pinto beans', 'Onion', 'Garlic', 'Oil']],
      ['Street Corn with Cheese', 'veg', 'cheese', ['Corn', 'Sour cream', 'Vegetarian queso fresco', 'Lime', 'Chilli powder']],
      ['Pico de Gallo', 'vegan', 'none', ['Tomato', 'Onion', 'Jalapeño', 'Cilantro', 'Lime']],
      ['Cabbage and Lime Slaw', 'vegan', 'none', ['Cabbage', 'Carrot', 'Cilantro', 'Lime']],
      ['Cilantro Lime Rice', 'vegan', 'none', ['Rice', 'Cilantro', 'Lime']],
      ['Avocado and Radish Salad', 'vegan', 'none', ['Avocado', 'Radish', 'Lettuce', 'Lime']],
    ]),
  ],
};
