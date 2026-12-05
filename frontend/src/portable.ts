/// <reference types="vite/client" />

export const portableReader = import.meta.env.MODE === 'portable';

export const publicDemo = import.meta.env.MODE === 'demo';
export const sampleReader = portableReader || publicDemo;
