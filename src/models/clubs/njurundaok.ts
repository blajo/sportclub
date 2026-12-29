import { IMobxClubModelProps } from '../../models/mobxClubModel';

const njurundaok: IMobxClubModelProps = {
  title: 'Njurunda OK',
  clubInfo: {
    name: 'Njurunda OK',
    organisationNumber: '889200-8171',
    address1: 'Guldvägen 31',
    zip: '862 40',
    city: 'Njurunda'
  },
  defaultLanguage: 'sv',
  map: {
    center: [17.39400, 62.26095],
    defaultZoomLevel: 10,
    saveUrl: 'https://njurundaok.se/map/tracks/save.php',
    queryUrl: 'https://njurundaok.se/map/tracks/jsonMapTracksQuery.php',
    requireLogin: true,
    layers: [
      {
        type: 'group',
        id: 'OrienteeringTileLayers',
        title: 'Njurunda OKs kartor 2026',
        layers: [
          {
            type: 'base-tile',
            id: 'OrienteeringTileLayer',
            title: 'Orienteringskarta',
            urlTemplate: 'https://njurundaok.se/maptiles/orienteering/{z}/{x}/{y}.png',
            minZoomLevel: 14,
            maxZoomLevel: 17,
            fullExtent: {
              xmin: 16.98,
              ymin: 62.1,
              xmax: 17.75,
              ymax: 62.35
            },
            zoomExtent: {
              xmin: 16.98,
              ymin: 62.1,
              xmax: 17.75,
              ymax: 62.35
            }
          }
        ]
      },
  ],
  },
  loginUrl: 'https://njurundaok.se/log_in.php',
  logoutUrl: 'https://njurundaok.se/log_out.php',
  settings: {
    queryUrl: 'https://njurundaok.se/settings/jsonSettingsQuery.php',
    saveUrl: 'https://njurundaok.se/settings/save.php'
  },
  socialLogin: {
    googleUrl: 'https://njurundaok.se/oauth/google.php',
    googleClientId: '753651875664-9ag4o6bj745bjtmgu43dpt8dihhs0pdi.apps.googleusercontent.com',
    facebookUrl: undefined, //'https://njurundaok.se/oauth/facebook.php',
    appleUrl: 'https://njurundaok.se/oauth/apple.php',
    accountsUrl: 'https://njurundaok.se/users/accounts.php'
  },
  social: {
    queryUrl: 'https://njurundaok.se/social/jsonSocialQuery.php',
    updateUrl: 'https://njurundaok.se/social/save.php'
  },
  attachmentUrl: 'https://njurundaok.se/showfile.php?iFileID=',
  invoice: {
    breakMonthDay: '1031',
    daysToDueDate: 30,
    account: '555-3862',
    accountType: 'Bankgiro',
    swishNumber: '123-419 95 50',
    message: 'Tävlingsavgift, {name}'
  },
  titleLogo: {
    url: 'https://njurundaok.se/images/NOKBanner.png',
    width: 1000,
    height: 100,
  },
  logo: {
    url: 'https://njurundaok.se/images/icons/nok80transp.png',
    width: 80,
    height: 80,
  },
  theme: {
    palette: {
      primary: {
        main: '#800020',
        contrastText: '#ffffff',
      },
      secondary: {
        main: '#ffffff',
        contrastText: '#000000',
      },
      error: {
        main: '#aa3333',
        contrastText: '#000000',
      },
      contrastThreshold: 3,
      tonalOffset: 0.2,
    },
    typography: {
      fontFamily:
        '-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif,"Apple Color Emoji","Segoe UI Emoji","Segoe UI Symbol"',
      fontSize: 12,
    },
  },
  modules: [
    {
      name: 'News',
      addUrl: 'https://njurundaok.se/news/save.php',
      deleteUrl: 'https://njurundaok.se/news/delete.php',
      updateUrl: 'https://njurundaok.se/news/save.php',
      queryUrl: 'https://njurundaok.se/news/jsonNewsQuery.php',
    },
    {
      name: 'Calendar',
      queryUrl: 'https://njurundaok.se/calendar/jsonCalendarQuery.php',
      addUrl: 'https://njurundaok.se/calendar/saveCalendar.php',
      deleteUrl: 'https://njurundaok.se/calendar/delete.php',
      updateUrl: 'https://njurundaok.se/calendar/saveCalendar.php',
    },
    { name: 'ScoringBoard' },
    { name: 'Eventor' },
    {
      name: 'EventMap',
      queryUrl: 'https://njurundaok.se/eventmap/jsonEventMapQuery.php',
      addUrl: 'https://njurundaok.se/eventmap/save.php',
      updateUrl: 'https://njurundaok.se/eventmap/save.php',
      deleteUrl: 'https://njurundaok.se/eventmap/delete.php'
    },
    {
      name: 'Results',
      addUrl: 'https://njurundaok.se/result/save.php',
      deleteUrl: 'https://njurundaok.se/result/delete.php',
      updateUrl: 'https://njurundaok.se/result/save.php',
      queryUrl: 'https://njurundaok.se/result/jsonResultQuery.php',
    },
    {
      name: 'Users',
      addUrl: 'https://njurundaok.se/users/save.php',
      deleteUrl: 'https://njurundaok.se/users/delete.php',
      updateUrl: 'https://njurundaok.se/users/save.php',
      queryUrl: 'https://njurundaok.se/users/jsonUserQuery.php',
    },
    { name: 'Photo' },
    {
      name: 'HTMLEditor',
      addUrl: 'https://njurundaok.se/htmlEditor/save.php',
      deleteUrl: 'https://njurundaok.se/htmlEditor/delete.php',
      updateUrl: 'https://njurundaok.se/htmlEditor/save.php',
      queryUrl: 'https://njurundaok.se/htmlEditor/jsonHtmlEditorQuery.php',
    },
    {
      name: 'Files',
      addUrl: 'https://njurundaok.se/files/save.php',
      deleteUrl: 'https://njurundaok.se/files/delete.php',
      updateUrl: 'https://njurundaok.se/files/save.php',
      queryUrl: 'https://njurundaok.se/files/jsonFilesQuery.php'
    },
    {
      name: 'MapFiles',
      queryUrl: 'https://njurundaok.se/mapfiles/jsonMapFilesQuery.php',
      addUrl: 'https://njurundaok.se/mapfiles/upload.php',
      updateUrl: 'https://njurundaok.se/mapfiles/update.php',
      deleteUrl: 'https://njurundaok.se/mapfiles/delete.php',
      downloadUrl: 'https://njurundaok.se/mapfiles/download.php'
    }
  ],
  links: [{ name: 'SOFT', url: 'https://www.svenskorientering.se' }],
  sports: ['Orientering'],
  eventor: {
    organisationId: 274,
    districtOrganisationId: 14,
    defaultOrganisationIdsNearbyAndClub: ['374', '568', '424', '215', '649', '618', '587'],
    defaultParentOrganisationIdsNational: [],
    defaultParentOrganisationIdsDistrict: ['11', '19', '5']
  },
  corsProxy: 'https://njurundaok.se/proxy.php?csurl=',
  eventorCorsProxy: 'https://njurundaok.se/eventorProxyWithCache.php',
  //oldUrl: 'https://njurundaok.org/',
  //facebookUrl: 'https://www.facebook.com/njurundaok',
  sponsors: [
    {
      name: 'SCA',
      logo: {
        url: 'https://njurundaok.se/images/sponsors/sca_logotyp_hemsida_150x50-px.png',
        width: 182,
        height: 94
      },
      url: 'https://www.sca.com/',
      active: true
    },
    {
      name: 'Sundsvalls kommun',
      logo: {
        url: 'https://njurundaok.se/images/sponsors/MedStödAvSundsvallsKommun.png',
        width: 303,
        height: 426
      },
      url: 'https://www.sundsvall.se/',
      active: true
    },
    {
      name: 'Gräsroten Svenska spel',
      logo: {
        url: 'https://njurundaok.se/images/sponsors/Grasroten_Foreningsmaterial_banner_195x150.gif',
        width: 195,
        height: 150
      },
      url: 'https://www.svenskaspel.se/grasroten',
      active: true
    },
    {
      name: 'Hälsinglands Sparbank',
      logo: {
        url: 'https://njurundaok.se/images/sponsors/8129-halsinglands-sparbank-logo-default.png',
        width: 174,
        height: 54
      },
      url: 'https://www.halsinglandssparbank.se',
      active: true
    }
  ],
};

export default njurundaok;
