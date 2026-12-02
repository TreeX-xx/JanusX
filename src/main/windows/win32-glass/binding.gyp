{
  'targets': [{
    'target_name': 'workbench_glass',
    'sources': ['sidebar.cpp'],
    'defines': ['NAPI_VERSION=8', 'NOMINMAX', 'WIN32_LEAN_AND_MEAN'],
    'libraries': ['windowsapp.lib', 'dwmapi.lib', 'CoreMessaging.lib', 'comctl32.lib'],
    'msvs_settings': {
      'VCCLCompilerTool': { 'AdditionalOptions': ['/std:c++20'], 'ExceptionHandling': 1 }
    }
  }]
}
