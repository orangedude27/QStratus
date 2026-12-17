cmake_minimum_required(VERSION 3.10)

project(stratusd)

find_package(PkgConfig REQUIRED)
pkg_check_modules(XKBCOMMON REQUIRED IMPORTED_TARGET xkbcommon)
pkg_check_modules(WAYLAND_CLIENT REQUIRED IMPORTED_TARGET wayland-client)

set(INPUT_PROTOCOLS
  wlr-virtual-pointer-unstable-v1
  virtual-keyboard-unstable-v1
)
set(INPUT_PROTO_SRCS)
set(INPUT_PROTO_HDRS)
foreach(proto ${INPUT_PROTOCOLS})
  set(proto_xml "${CMAKE_CURRENT_SOURCE_DIR}/protocols/${proto}.xml")
  set(proto_hdr "${CMAKE_CURRENT_BINARY_DIR}/${proto}-client-protocol.h")
  set(proto_src "${CMAKE_CURRENT_BINARY_DIR}/${proto}-protocol.c")
  add_custom_command(
    OUTPUT "${proto_hdr}"
    COMMAND wayland-scanner client-header "${proto_xml}" "${proto_hdr}"
    DEPENDS wayland-scanner "${proto_xml}"
  )
  add_custom_command(
    OUTPUT "${proto_src}"
    COMMAND wayland-scanner private-code "${proto_xml}" "${proto_src}"
    DEPENDS wayland-scanner "${proto_xml}"
  )
  list(APPEND INPUT_PROTO_HDRS "${proto_hdr}")
  list(APPEND INPUT_PROTO_SRCS "${proto_src}")
endforeach()

file(GLOB_RECURSE sourcefiles CONFIGURE_DEPENDS "src/*.h" "src/*.c" "include/*.h")

add_library(Input STATIC ${sourcefiles} ${INPUT_PROTO_SRCS} ${INPUT_PROTO_HDRS})
target_include_directories(Input
  PUBLIC include
  PRIVATE ${LIBEVDEV_INCLUDE_DIRS} ${CMAKE_CURRENT_BINARY_DIR}
)
target_link_libraries(Input PRIVATE SideCar ${LIBCJSON_LIBRARIES}
  ${LIBEVDEV_LIBRARIES} PkgConfig::WAYLAND_CLIENT PkgConfig::XKBCOMMON)
