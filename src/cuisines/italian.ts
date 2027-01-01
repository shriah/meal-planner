import { BREAKFAST, COOKED, mains, PASTA, SHARED, sides, SOUPS, WRAPS } from './common';
import type { Cuisine } from './types';

// Parmesan is always made with animal rennet, and mozzarella and ricotta often are, so the vegetarian kind is named.
// Pasta is dried and gnocchi and lasagne sheets egg-free, as fresh ones hold egg.
export const italian: Cuisine = {
  id: 'italian',
  label: 'Italian',
  examples: ['Mushroom Risotto', 'Spaghetti Bolognese'],
  region: 'italian',
  ...SHARED,
  ingredients: {
    vegetables: [
      'Arugula', 'Basil', 'Bell pepper', 'Berries', 'Carrot', 'Celery', 'Cherry tomatoes', 'Cucumber', 'Eggplant', 'Garlic', 'Green beans', 'Lemon', 'Mushrooms',
      'Onion', 'Parsley', 'Potato', 'Red chilli', 'Red onion', 'Sage', 'Spinach', 'Tomato', 'Zucchini',
    ],
    dairy: ['Butter', 'Eggs', 'Milk', 'Vegetarian mozzarella', 'Vegetarian parmesan', 'Vegetarian ricotta', 'Yogurt'],
    meat: ['Chicken', 'Clams', 'Ground beef', 'Pancetta', 'Prosciutto', 'White fish'],
    grains: ['Dried linguine', 'Dried penne', 'Dried soup pasta', 'Dried spaghetti', 'Egg-free lasagne sheets', 'Polenta', 'Risotto rice', 'Semolina'],
    groceries: [
      'Borlotti beans', 'Bread', 'Canned tomatoes', 'Canned tuna', 'Ciabatta', 'Egg-free potato gnocchi', 'Honey', 'Jam', 'Olive oil focaccia', 'Olives', 'Pizza dough',
      'Vegetable stock', 'Vegetarian pesto', 'Walnuts', 'White beans',
    ],
    staples: ['Cinnamon', 'Olive oil', 'Red wine vinegar', 'Sugar'],
  },
  dishes: [
    ...mains(BREAKFAST, [
      ['Ricotta and Honey Toast', 'veg', 'cheese', ['Bread', 'Vegetarian ricotta', 'Honey']],
      ['Bread with Butter and Jam', 'veg', 'none', ['Bread', 'Butter', 'Jam']],
      ['Yogurt with Berries and Walnuts', 'veg', 'none', ['Yogurt', 'Berries', 'Walnuts', 'Honey']],
      ['Focaccia with Tomatoes', 'veg', 'none', ['Olive oil focaccia', 'Cherry tomatoes', 'Olive oil']],
      ['Sweet Semolina', 'veg', 'none', ['Semolina', 'Milk', 'Sugar', 'Cinnamon']],
      ['Tomato Bruschetta', 'veg', 'none', ['Ciabatta', 'Tomato', 'Garlic', 'Basil', 'Olive oil']],
      ['Zucchini Frittata', 'egg', 'egg', ['Eggs', 'Zucchini', 'Onion', 'Vegetarian parmesan']],
    ]),
    ...mains(SOUPS, [
      ['Minestrone', 'vegan', 'beans and lentils', ['Borlotti beans', 'Carrot', 'Celery', 'Zucchini', 'Canned tomatoes', 'Dried soup pasta', 'Vegetable stock']],
      ['Pasta e Fagioli', 'vegan', 'beans and lentils', ['Borlotti beans', 'Dried soup pasta', 'Carrot', 'Celery', 'Garlic', 'Vegetable stock']],
      ['Caprese Salad with Bread', 'veg', 'cheese', ['Tomato', 'Vegetarian mozzarella', 'Basil', 'Olive oil', 'Ciabatta']],
      ['Panzanella', 'veg', 'none', ['Ciabatta', 'Tomato', 'Cucumber', 'Red onion', 'Basil', 'Red wine vinegar']],
      ['Tuna and White Bean Salad', 'meat', 'fish', ['Canned tuna', 'White beans', 'Red onion', 'Parsley', 'Lemon']],
    ]),
    ...mains(WRAPS, [
      ['Grilled Vegetable Panini', 'veg', 'cheese', ['Ciabatta', 'Eggplant', 'Zucchini', 'Vegetarian mozzarella', 'Vegetarian pesto']],
      ['Prosciutto Panini', 'meat', 'pork', ['Ciabatta', 'Prosciutto', 'Vegetarian mozzarella', 'Arugula']],
    ]),
    ...mains(PASTA, [
      ['Spaghetti with Tomato and Basil', 'vegan', 'none', ['Dried spaghetti', 'Canned tomatoes', 'Garlic', 'Basil', 'Olive oil']],
      ['Pesto Penne with Green Beans', 'veg', 'cheese', ['Dried penne', 'Vegetarian pesto', 'Green beans', 'Potato']],
      ['Penne Arrabbiata', 'vegan', 'none', ['Dried penne', 'Canned tomatoes', 'Garlic', 'Red chilli', 'Olive oil']],
      ['Mushroom Risotto', 'veg', 'cheese', ['Risotto rice', 'Mushrooms', 'Onion', 'Vegetable stock', 'Butter', 'Vegetarian parmesan']],
      ['Gnocchi with Tomato and Mozzarella', 'veg', 'cheese', ['Egg-free potato gnocchi', 'Canned tomatoes', 'Vegetarian mozzarella', 'Basil']],
      ['Spaghetti Bolognese', 'meat', 'beef', ['Dried spaghetti', 'Ground beef', 'Canned tomatoes', 'Onion', 'Carrot', 'Celery']],
      ['Spaghetti Carbonara', 'meat', 'pork', ['Dried spaghetti', 'Pancetta', 'Eggs', 'Vegetarian parmesan']],
      ['Linguine with Clams', 'meat', 'fish', ['Dried linguine', 'Clams', 'Garlic', 'Parsley', 'Olive oil']],
    ]),
    ...mains(COOKED, [
      ['Margherita Pizza', 'veg', 'cheese', ['Pizza dough', 'Canned tomatoes', 'Vegetarian mozzarella', 'Basil']],
      ['Mushroom Pizza', 'veg', 'cheese', ['Pizza dough', 'Canned tomatoes', 'Vegetarian mozzarella', 'Mushrooms']],
      ['Eggplant Parmigiana', 'veg', 'cheese', ['Eggplant', 'Canned tomatoes', 'Vegetarian mozzarella', 'Vegetarian parmesan', 'Basil']],
      ['Vegetable Lasagne', 'veg', 'cheese', ['Egg-free lasagne sheets', 'Zucchini', 'Spinach', 'Vegetarian ricotta', 'Vegetarian mozzarella', 'Canned tomatoes']],
      ['Polenta with Mushrooms', 'veg', 'cheese', ['Polenta', 'Mushrooms', 'Garlic', 'Butter', 'Vegetarian parmesan']],
      ['Chicken Cacciatore', 'meat', 'chicken', ['Chicken', 'Canned tomatoes', 'Bell pepper', 'Onion', 'Olives']],
      ['Baked Fish with Tomatoes and Olives', 'meat', 'fish', ['White fish', 'Cherry tomatoes', 'Olives', 'Potato', 'Olive oil']],
    ]),
    ...sides([
      ['Garlic Bread', 'veg', 'none', ['Ciabatta', 'Butter', 'Garlic', 'Parsley']],
      ['Arugula and Tomato Salad', 'vegan', 'none', ['Arugula', 'Cherry tomatoes', 'Lemon', 'Olive oil']],
      ['Grilled Zucchini', 'vegan', 'none', ['Zucchini', 'Garlic', 'Olive oil']],
      ['Spinach with Garlic', 'vegan', 'none', ['Spinach', 'Garlic', 'Olive oil']],
      ['White Beans with Sage', 'vegan', 'beans and lentils', ['White beans', 'Sage', 'Garlic', 'Olive oil']],
      ['Roast Peppers', 'vegan', 'none', ['Bell pepper', 'Garlic', 'Olive oil']],
      ['Caponata', 'vegan', 'none', ['Eggplant', 'Celery', 'Olives', 'Canned tomatoes', 'Red wine vinegar']],
    ]),
  ],
};
