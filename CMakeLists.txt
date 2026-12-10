# Desktop build of the synth engine for testing and rendering demos.
# The iOS app compiles the same Engine/ sources directly through Xcode.
cmake_minimum_required(VERSION 3.16)
project(SynthEngine CXX)
set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
if(NOT CMAKE_BUILD_TYPE)
  set(CMAKE_BUILD_TYPE Release)
endif()
add_compile_options(-Wall -Wextra -Wno-unused-parameter)

add_library(synthengine STATIC Engine/SynthEngine.cpp Engine/Presets.cpp Engine/SoundFile.cpp)
target_include_directories(synthengine PUBLIC Engine)

add_executable(render tools/render.cpp)
target_link_libraries(render synthengine)

add_executable(engine_tests tools/tests.cpp)
target_link_libraries(engine_tests synthengine)

# Pitch corrector (Soul Tune) — engine, tests, and a command-line WAV processor.
add_library(pitchtune STATIC Engine/PitchTune.cpp)
target_include_directories(pitchtune PUBLIC Engine)

add_executable(tune_tests tools/tune_tests.cpp)
target_link_libraries(tune_tests pitchtune)

add_executable(tune tools/tune.cpp)
target_link_libraries(tune pitchtune)
