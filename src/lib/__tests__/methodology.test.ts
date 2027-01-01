import { describe, expect, it } from 'vitest';
import htmlContent from '../../../index.html?raw';

describe('Calculation Methodology Section (index.html)', () => {
  it('includes the clearly labeled methodology section and heading', () => {
    expect(htmlContent).toContain('id="methodology-heading"');
    expect(htmlContent).toContain('aria-labelledby="methodology-heading"');
    expect(htmlContent).toContain('How this data was calculated</h2>');
  });

  it('contains all key topic cards and disclaimers in semantic structure', () => {
    expect(htmlContent).toContain('Weather Data &amp; Models</h3>');
    expect(htmlContent).toContain('How Elevation Is Established</h3>');
    expect(htmlContent).toContain('Where the Math &amp; Thresholds Come From</h3>');
    expect(htmlContent).toContain('Real-World Limitations &amp; Disclaimers</h2>');
  });

  it('explains weather data sources, models, and refresh cadence', () => {
    expect(htmlContent).toContain('https://open-meteo.com/');
    expect(htmlContent).toContain('Open-Meteo');
    expect(htmlContent).toContain('8-day hourly forecast');
    expect(htmlContent).toContain('NOAA HRRR');
    expect(htmlContent).toContain('RRFS');
    expect(htmlContent).toContain('NOAA GFS');
    expect(htmlContent).toContain('ECMWF IFS');
    expect(htmlContent).toContain('10 minutes');
    expect(htmlContent).toContain('refresh button');
  });

  it('honestly explains resort elevation origin and mid-mountain calculation', () => {
    expect(htmlContent).toContain('approximate figures compiled from commonly published ski-resort stats');
    expect(htmlContent).toContain('AI model\'s built-in knowledge of published resort data rather than pulled from Google Maps, USGS, or an automated web scrape');
    expect(htmlContent).toContain('halfway point between each resort\'s base and summit elevations');
    expect(htmlContent).toContain('estimate air pressure for the wet-bulb calculation');
  });

  it('details the wet-bulb math, ISA formula, and industry thresholds', () => {
    expect(htmlContent).toContain('Arden Buck (1981) equation');
    expect(htmlContent).toContain('International Standard Atmosphere (ISA)');
    expect(htmlContent).toContain('psychrometric energy-balance equation');
    expect(htmlContent).toContain('HKD Snowmakers');
    expect(htmlContent).toContain('TechnoAlpin');
    expect(htmlContent).toContain('Optimal:');
    expect(htmlContent).toContain('Good:');
    expect(htmlContent).toContain('Marginal:');
    expect(htmlContent).toContain('Too Warm:');
  });

  it('includes all three required real-world disclaimers', () => {
    expect(htmlContent).toContain('Weather model vs. on-hill sensor:');
    expect(htmlContent).toContain('1–4°F');
    expect(htmlContent).toContain('Gun &amp; water differences:');
    expect(htmlContent).toContain('Snomax');
    expect(htmlContent).toContain('28°F wet-bulb is a rule of thumb');
    expect(htmlContent).toContain('Approximate resort elevations &amp; standard pressure:');
    expect(htmlContent).toContain('open an issue');
  });

  it('contains no internal code identifiers, variable names, or source file paths in the methodology text', () => {
    const methodologySectionMatch = htmlContent.match(
      /<section class="methodology-section"[\s\S]*?<\/section>/,
    );
    expect(methodologySectionMatch).not.toBeNull();
    const sectionHtml = methodologySectionMatch ? methodologySectionMatch[0] : '';

    // Must not refer to source files, functions, internal variables, or query params
    const forbiddenIdentifiers = [
      'psychrometrics.ts',
      'weather.ts',
      'schema.ts',
      'solveWetBulb',
      'fToC',
      'cToF',
      'tempC',
      'wetBulbC',
      'parseOpenMeteoResponse',
      'hourly=',
      'temperature_2m',
      'relative_humidity_2m',
    ];

    for (const id of forbiddenIdentifiers) {
      expect(sectionHtml).not.toContain(id);
    }

    // Must not have inline styles or inline scripts
    expect(sectionHtml).not.toMatch(/style\s*=/i);
    expect(sectionHtml).not.toContain('<script');
  });
});

describe('Timeline Methodology Link (index.html)', () => {
  it('contains a link below the forecast slider pointing to #methodology-heading', () => {
    const chartFigureMatch = htmlContent.match(/<figure class="chart-figure"[\s\S]*?<\/figure>/);
    expect(chartFigureMatch).not.toBeNull();
    const figureHtml = chartFigureMatch ? chartFigureMatch[0] : '';

    const timelineIndex = figureHtml.indexOf('class="timeline-panel"');
    const linkIndex = figureHtml.indexOf('href="#methodology-heading"');
    expect(timelineIndex).toBeGreaterThan(-1);
    expect(linkIndex).toBeGreaterThan(timelineIndex);
    expect(figureHtml).toContain('How this was calculated</a>');
  });
});

describe('Collapsible Explainer, Methodology & Disclaimers Sections (index.html)', () => {
  it('renders How Snowmaking Works in a collapsed-by-default details element', () => {
    const explainerMatch = htmlContent.match(/<section class="explainer-section"[\s\S]*?<\/section>/);
    expect(explainerMatch).not.toBeNull();
    const html = explainerMatch ? explainerMatch[0] : '';
    expect(html).toContain('<details class="reference-details" id="explainer-details">');
    expect(html).not.toMatch(/<details[^>]*\bopen\b/);
    expect(html).toContain('<summary class="reference-summary">');
    expect(html).toContain('How Snowmaking Works</h2>');
  });

  it('renders How this data was calculated in a collapsed-by-default details element', () => {
    const methodologyMatch = htmlContent.match(/<section class="methodology-section"[\s\S]*?<\/section>/);
    expect(methodologyMatch).not.toBeNull();
    const html = methodologyMatch ? methodologyMatch[0] : '';
    expect(html).toContain('<details class="reference-details" id="methodology-details">');
    expect(html).not.toMatch(/<details[^>]*\bopen\b/);
    expect(html).toContain('<summary class="reference-summary">');
    expect(html).toContain('id="methodology-heading"');
  });

  it('renders Real-World Limitations & Disclaimers as a standalone collapsed-by-default section', () => {
    const disclaimersMatch = htmlContent.match(/<section class="disclaimers-section"[\s\S]*?<\/section>/);
    expect(disclaimersMatch).not.toBeNull();
    const html = disclaimersMatch ? disclaimersMatch[0] : '';
    expect(html).toContain('<details class="reference-details" id="disclaimers-details">');
    expect(html).not.toMatch(/<details[^>]*\bopen\b/);
    expect(html).toContain('<summary class="reference-summary">');
    expect(html).toContain('id="disclaimers-heading"');
    expect(html).toContain('Real-World Limitations &amp; Disclaimers</h2>');
  });
});

describe('Site Footer (index.html)', () => {
  it('contains a link to the GitHub repository with secure attributes and no methodology link', () => {
    const footerMatch = htmlContent.match(/<footer class="site-footer"[\s\S]*?<\/footer>/);
    expect(footerMatch).not.toBeNull();
    const footerHtml = footerMatch ? footerMatch[0] : '';

    expect(footerHtml).toContain('href="https://github.com/charlesbaer/snowmakingconditions"');
    const gitHubLinkMatches = footerHtml.match(/href="https:\/\/github\.com\/charlesbaer\/snowmakingconditions"/g);
    expect(gitHubLinkMatches).toHaveLength(1);
    expect(footerHtml).toContain('rel="noopener noreferrer"');
    expect(footerHtml).toContain('target="_blank"');
    expect(footerHtml).toContain('GitHub');
    expect(footerHtml).not.toContain('href="#methodology-heading"');
    expect(footerHtml).not.toContain('How this data was calculated');
  });
});
