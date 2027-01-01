import { ingredientKey } from '@/lib/ingredients';
import type { IngredientRecord, ShopGroupId } from '@/types/ingredient';

// The ingredients the starter dishes use, by shop group. Data only: the Indian cuisine and the v31 upgrade read it.
export const STARTER_INGREDIENTS_BY_GROUP: Record<Exclude<ShopGroupId, 'other'>, string[]> = {
  vegetables: [
    'Amaranth leaves', 'Ash gourd', 'Beans', 'Beetroot', 'Bhindi', 'Brinjal', 'Cabbage', 'Capsicum', 'Carrot', 'Cauliflower',
    'Coconut', 'Coriander leaves', 'Cucumber', 'Curry leaves', 'Drumstick', 'Garlic', 'Ginger', 'Green chilli', 'Green peas',
    'Lemon', 'Mint leaves', 'Onion', 'Potato', 'Raw banana', 'Small onions', 'Spinach', 'Spring onion', 'Tomato', 'Yam',
  ],
  dairy: ['Butter', 'Cream', 'Curd', 'Eggs', 'Milk', 'Paneer'],
  meat: ['Chicken', 'Fish', 'Mutton', 'Prawns'],
  grains: [
    'Atta', 'Basmati rice', 'Besan', 'Brown rice', 'Chana dal', 'Cornflour', 'Idli rice', 'Kabuli chana', 'Kala chana', 'Maida',
    'Moong dal', 'Rajma', 'Rava', 'Rice', 'Roasted chana dal', 'Toor dal', 'Urad dal', 'Vermicelli', 'Whole urad dal',
  ],
  groceries: [
    'Baking powder', 'Cashews', 'Chilli sauce', 'Chole masala', 'Coconut milk', 'Fryums', 'Gulab jamun mix', 'Jaggery',
    'Kasuri methi', 'Kokum', 'Lime pickle', 'Mango pickle', 'Mixed pickle', 'Papad', 'Peanuts', 'Raisins', 'Rasam powder',
    'Sambar powder', 'Soy sauce', 'Tamarind', 'Yeast',
  ],
  staples: [
    'Amchur', 'Black pepper', 'Cardamom', 'Coriander powder', 'Coriander seeds', 'Dry red chillies', 'Garam masala', 'Ghee', 'Hing',
    'Jeera', 'Methi seeds', 'Mustard seeds', 'Oil', 'Red chilli powder', 'Salt', 'Sugar', 'Turmeric', 'Whole garam masala',
  ],
};

export const STARTER_INGREDIENTS: IngredientRecord[] = (Object.entries(STARTER_INGREDIENTS_BY_GROUP) as [ShopGroupId, string[]][])
  .flatMap(([group, names]) => names.map((name) => ({ key: ingredientKey(name), name, group })));

/** What to buy for each starter dish, by the dish's name. Salt is left out: nearly every dish needs it. */
export const STARTER_DISH_INGREDIENTS: Record<string, string[]> = {
  // Bases
  'Plain Rice': ['Rice'],
  'Basmati Rice': ['Basmati rice'],
  'Brown Rice': ['Brown rice'],
  'Jeera Rice': ['Basmati rice', 'Jeera', 'Oil', 'Coriander leaves'],
  'Lemon Rice': ['Rice', 'Lemon', 'Peanuts', 'Chana dal', 'Green chilli', 'Curry leaves', 'Mustard seeds', 'Turmeric'],
  'Tamarind Rice': ['Rice', 'Tamarind', 'Peanuts', 'Jaggery', 'Curry leaves', 'Dry red chillies', 'Mustard seeds'],
  'Curd Rice': ['Rice', 'Curd', 'Milk', 'Ginger', 'Green chilli', 'Curry leaves', 'Mustard seeds'],
  'Tomato Rice': ['Rice', 'Tomato', 'Onion', 'Ginger', 'Garlic', 'Green chilli', 'Curry leaves'],
  'Coconut Rice': ['Rice', 'Coconut', 'Cashews', 'Urad dal', 'Green chilli', 'Curry leaves', 'Mustard seeds'],
  Pulao: ['Basmati rice', 'Onion', 'Carrot', 'Beans', 'Green peas', 'Mint leaves', 'Whole garam masala', 'Ghee'],
  Chapati: ['Atta', 'Oil'],
  Roti: ['Atta', 'Oil'],
  Paratha: ['Atta', 'Ghee'],
  Naan: ['Maida', 'Curd', 'Butter', 'Baking powder'],
  Kulcha: ['Maida', 'Curd', 'Butter', 'Baking powder', 'Coriander leaves'],
  Puri: ['Atta', 'Rava', 'Oil'],
  Poori: ['Atta', 'Rava', 'Oil'],
  'Malabar Parotta': ['Maida', 'Milk', 'Sugar', 'Oil'],
  Idli: ['Idli rice', 'Urad dal', 'Methi seeds'],
  Dosa: ['Idli rice', 'Urad dal', 'Methi seeds', 'Oil'],
  'Masala Dosa': ['Idli rice', 'Urad dal', 'Potato', 'Onion', 'Green chilli', 'Curry leaves', 'Mustard seeds', 'Turmeric'],
  Appam: ['Rice', 'Coconut', 'Yeast', 'Sugar'],
  Uttapam: ['Idli rice', 'Urad dal', 'Onion', 'Tomato', 'Green chilli', 'Coriander leaves'],
  Upma: ['Rava', 'Onion', 'Ginger', 'Green chilli', 'Curry leaves', 'Urad dal', 'Mustard seeds'],
  Pongal: ['Rice', 'Moong dal', 'Cashews', 'Ginger', 'Curry leaves', 'Ghee', 'Black pepper', 'Jeera'],
  // Curries (Sambar and Rasam are also starter extras)
  Sambar: ['Toor dal', 'Tamarind', 'Sambar powder', 'Drumstick', 'Small onions', 'Tomato', 'Carrot', 'Curry leaves'],
  Rasam: ['Tomato', 'Tamarind', 'Rasam powder', 'Toor dal', 'Garlic', 'Curry leaves', 'Coriander leaves'],
  'Dal Tadka': ['Toor dal', 'Onion', 'Tomato', 'Garlic', 'Coriander leaves', 'Ghee', 'Jeera', 'Dry red chillies'],
  'Dal Makhani': ['Whole urad dal', 'Rajma', 'Onion', 'Tomato', 'Ginger', 'Garlic', 'Butter', 'Cream'],
  Rajma: ['Rajma', 'Onion', 'Tomato', 'Ginger', 'Garlic', 'Green chilli', 'Garam masala'],
  Chole: ['Kabuli chana', 'Onion', 'Tomato', 'Ginger', 'Garlic', 'Green chilli', 'Chole masala'],
  'Palak Paneer': ['Spinach', 'Paneer', 'Onion', 'Tomato', 'Ginger', 'Garlic', 'Green chilli', 'Cream'],
  'Paneer Butter Masala': ['Paneer', 'Onion', 'Tomato', 'Garlic', 'Cashews', 'Butter', 'Cream', 'Kasuri methi'],
  'Kadai Paneer': ['Paneer', 'Capsicum', 'Onion', 'Tomato', 'Ginger', 'Garlic', 'Coriander seeds', 'Dry red chillies'],
  'Butter Chicken': ['Chicken', 'Curd', 'Tomato', 'Ginger', 'Garlic', 'Butter', 'Cream', 'Kasuri methi'],
  'Chicken Curry': ['Chicken', 'Onion', 'Tomato', 'Ginger', 'Garlic', 'Green chilli', 'Coriander leaves', 'Garam masala'],
  'Mutton Curry': ['Mutton', 'Onion', 'Tomato', 'Ginger', 'Garlic', 'Curd', 'Coriander leaves', 'Garam masala'],
  'Fish Curry (South Indian)': ['Fish', 'Tamarind', 'Small onions', 'Tomato', 'Garlic', 'Curry leaves', 'Red chilli powder'],
  'Fish Curry (Coastal)': ['Fish', 'Coconut', 'Kokum', 'Onion', 'Ginger', 'Green chilli', 'Dry red chillies', 'Turmeric'],
  'Prawn Curry': ['Prawns', 'Coconut milk', 'Onion', 'Tomato', 'Ginger', 'Garlic', 'Curry leaves'],
  'Egg Curry': ['Eggs', 'Onion', 'Tomato', 'Ginger', 'Garlic', 'Coriander leaves', 'Garam masala'],
  'Mixed Veg Curry': ['Carrot', 'Beans', 'Green peas', 'Potato', 'Onion', 'Tomato', 'Ginger', 'Garlic'],
  'Aloo Matar': ['Potato', 'Green peas', 'Onion', 'Tomato', 'Ginger', 'Garlic', 'Coriander leaves'],
  'Chana Masala': ['Kabuli chana', 'Onion', 'Tomato', 'Ginger', 'Garlic', 'Coriander leaves', 'Chole masala'],
  'Korma (Veg)': ['Carrot', 'Beans', 'Green peas', 'Potato', 'Onion', 'Curd', 'Cashews', 'Coconut'],
  'Kerala Stew (Veg)': ['Coconut milk', 'Potato', 'Carrot', 'Beans', 'Onion', 'Ginger', 'Green chilli', 'Curry leaves'],
  'Kerala Stew (Non-Veg)': ['Chicken', 'Coconut milk', 'Potato', 'Carrot', 'Onion', 'Ginger', 'Green chilli', 'Curry leaves'],
  Aviyal: ['Drumstick', 'Carrot', 'Beans', 'Raw banana', 'Ash gourd', 'Coconut', 'Green chilli', 'Curry leaves'],
  Kootu: ['Moong dal', 'Ash gourd', 'Coconut', 'Curry leaves', 'Jeera', 'Dry red chillies'],
  Kadhi: ['Curd', 'Besan', 'Onion', 'Ginger', 'Green chilli', 'Curry leaves', 'Methi seeds'],
  // Subzis
  'Aloo Gobi': ['Potato', 'Cauliflower', 'Onion', 'Tomato', 'Ginger', 'Coriander leaves', 'Turmeric'],
  'Bhindi Masala': ['Bhindi', 'Onion', 'Tomato', 'Garlic', 'Coriander powder', 'Amchur'],
  'Beans Thoran': ['Beans', 'Coconut', 'Green chilli', 'Curry leaves', 'Mustard seeds'],
  'Cabbage Thoran': ['Cabbage', 'Coconut', 'Green chilli', 'Curry leaves', 'Mustard seeds'],
  'Aloo Jeera': ['Potato', 'Green chilli', 'Coriander leaves', 'Jeera'],
  'Baingan Bharta': ['Brinjal', 'Onion', 'Tomato', 'Garlic', 'Green chilli', 'Coriander leaves'],
  'Palak (dry)': ['Spinach', 'Onion', 'Garlic', 'Dry red chillies'],
  'Mixed Veg (dry)': ['Carrot', 'Beans', 'Cauliflower', 'Green peas', 'Onion', 'Ginger'],
  'Gobi Manchurian (dry)': ['Cauliflower', 'Maida', 'Cornflour', 'Spring onion', 'Ginger', 'Garlic', 'Soy sauce', 'Chilli sauce'],
  'Paneer Bhurji': ['Paneer', 'Onion', 'Tomato', 'Capsicum', 'Green chilli', 'Coriander leaves'],
  'Aloo Fry': ['Potato', 'Curry leaves', 'Red chilli powder', 'Oil'],
  'Vendakkai Poriyal (Okra)': ['Bhindi', 'Onion', 'Coconut', 'Curry leaves', 'Urad dal', 'Mustard seeds'],
  'Beetroot Poriyal': ['Beetroot', 'Coconut', 'Green chilli', 'Curry leaves', 'Urad dal', 'Mustard seeds'],
  'Carrot Beans Poriyal': ['Carrot', 'Beans', 'Coconut', 'Green chilli', 'Curry leaves', 'Mustard seeds'],
  'Kootu Curry': ['Kala chana', 'Raw banana', 'Yam', 'Coconut', 'Curry leaves', 'Black pepper', 'Mustard seeds'],
  'Cauliflower Pepper Fry': ['Cauliflower', 'Onion', 'Garlic', 'Curry leaves', 'Black pepper'],
  'Potato Podimas': ['Potato', 'Coconut', 'Ginger', 'Green chilli', 'Lemon', 'Curry leaves', 'Urad dal'],
  'Keerai Masiyal': ['Spinach', 'Small onions', 'Garlic', 'Green chilli', 'Jeera'],
  'Thoran (mixed greens)': ['Amaranth leaves', 'Spinach', 'Coconut', 'Small onions', 'Green chilli', 'Mustard seeds'],
  'Capsicum Stir Fry': ['Capsicum', 'Onion', 'Garlic', 'Jeera'],
  // Extras
  Papad: ['Papad'],
  Fryums: ['Fryums'],
  'Mango Pickle': ['Mango pickle'],
  'Lime Pickle': ['Lime pickle'],
  'Mixed Pickle': ['Mixed pickle'],
  'Coconut Chutney': ['Coconut', 'Roasted chana dal', 'Ginger', 'Green chilli', 'Curry leaves', 'Mustard seeds'],
  'Tomato Chutney': ['Tomato', 'Onion', 'Garlic', 'Curry leaves', 'Urad dal', 'Dry red chillies'],
  'Curd / Yogurt': ['Curd'],
  Buttermilk: ['Curd', 'Ginger', 'Green chilli', 'Curry leaves', 'Hing'],
  Ghee: ['Ghee'],
  Raita: ['Curd', 'Onion', 'Cucumber', 'Coriander leaves', 'Jeera'],
  Kheer: ['Rice', 'Milk', 'Cashews', 'Raisins', 'Sugar', 'Cardamom'],
  Payasam: ['Vermicelli', 'Milk', 'Cashews', 'Raisins', 'Sugar', 'Ghee', 'Cardamom'],
  Halwa: ['Rava', 'Cashews', 'Raisins', 'Sugar', 'Ghee', 'Cardamom'],
  'Gulab Jamun': ['Gulab jamun mix', 'Milk', 'Sugar', 'Oil', 'Cardamom'],
};

const BY_DISH = new Map(Object.entries(STARTER_DISH_INGREDIENTS).map(([dish, names]) => [ingredientKey(dish), names]));

/** The dish with its starter ingredients, or the same object: only a dish that has none and still has a starter dish's name gets them. */
export function withStarterIngredients<T extends { name: string; ingredients?: string[] }>(dish: T): T {
  const names = dish.ingredients?.length ? undefined : BY_DISH.get(ingredientKey(dish.name));
  return names ? { ...dish, ingredients: [...names] } : dish;
}
