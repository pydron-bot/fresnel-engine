const style = new URLSearchParams(location.search).get('style');
if (style) await import('./districtPage');
else await import('./main');
export {};
