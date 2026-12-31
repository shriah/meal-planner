import { describe, expect, it } from 'vitest';
import { addIngredients, suggestIngredients, uniqueIngredients } from './ingredients';

const KNOWN = ['Curry leaves', 'Onion', 'Small onions', 'Spring onion'];

describe('addIngredients', () => {
  it('splits at commas and line breaks, trims, and skips what is there already', () => {
    expect(addIngredients(['Onion'], ' tomato ,, green   chilli\nONION, Tomato', [])).toEqual(['Onion', 'tomato', 'green chilli']);
  });

  it('takes the spelling already in use', () => {
    expect(addIngredients([], 'curryleaves, onion', KNOWN)).toEqual(['Curry leaves', 'Onion']);
  });

  it('adds nothing for blank text', () => {
    expect(addIngredients(['Onion'], '  , ', KNOWN)).toEqual(['Onion']);
  });
});

describe('suggestIngredients', () => {
  it('lists names containing the text, those starting with it first, without those already added', () => {
    expect(suggestIngredients('ON', [], KNOWN)).toEqual(['Onion', 'Small onions', 'Spring onion']);
    expect(suggestIngredients('on', ['onion'], KNOWN)).toEqual(['Small onions', 'Spring onion']);
    expect(suggestIngredients(' ', [], KNOWN)).toEqual([]);
    expect(suggestIngredients('on', [], KNOWN, 1)).toEqual(['Onion']);
  });
});

it('uniqueIngredients keeps one spelling of each name', () => {
  expect(uniqueIngredients(['Tomato', 'Onion', 'onion', 'TOMATO'])).toEqual(['Onion', 'Tomato']);
});
